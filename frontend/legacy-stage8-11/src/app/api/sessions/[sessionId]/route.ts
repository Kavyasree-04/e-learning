import { NextRequest, NextResponse } from "next/server";
import { currentOrganizationContext, currentUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { pool } from "@/lib/db";
import { readJsonObject } from "@/lib/request-body";
import { hasOnlyKeys, validateBooking } from "@/lib/scheduling";
import { resolveProjectScope, type ProjectRole, type ProjectScope } from "@/lib/project-scope";

export const runtime = "nodejs";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => json({ error: "Session unavailable." }, 404);
type Context = { params: Promise<{ sessionId: string }> };
const userRole = (globalRole: string, membershipRole?: string): ProjectRole | null => {
  const role = membershipRole ?? globalRole;
  return role === "student" || role === "mentor" ? role : null;
};

function joins(scope: ProjectScope) {
  return scope.kind === "tenant"
    ? `JOIN dataquest.dq_organizations o ON o.id=a.organization_id
       JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
       JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
       JOIN dataquest.dq_learners m ON m.id=a.mentor_id JOIN dataquest.dq_learners l ON l.id=a.learner_id`
    : `JOIN dataquest.dq_learners m ON m.id=a.mentor_id JOIN dataquest.dq_learners l ON l.id=a.learner_id`;
}

function sessionCondition(scope: ProjectScope, role: ProjectRole, sessionIdPlaceholder: string) {
  if (scope.kind === "legacy") return {
    sql: `s.id=$${sessionIdPlaceholder} AND s.organization_id IS NULL AND s.mentor_membership_id IS NULL AND s.learner_membership_id IS NULL
      AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
      AND s.${role === "mentor" ? "mentor_id" : "learner_id"}=$1 AND a.${role === "mentor" ? "mentor_id" : "learner_id"}=$1`,
    values: [scope.accountId],
  };
  const membership = role === "mentor" ? "mentor_membership_id" : "learner_membership_id";
  const account = role === "mentor" ? "mentor_id" : "learner_id";
  return {
    sql: `s.id=$${sessionIdPlaceholder} AND s.organization_id=$2 AND s.${membership}=$3 AND s.${account}=$1
      AND a.organization_id=$2 AND a.${membership}=$3 AND a.${account}=$1
      AND o.status='approved' AND mm.role='mentor' AND mm.status='active' AND lm.role='student' AND lm.status='active'
      AND m.account_status='active' AND l.account_status='active'`,
    values: [scope.accountId,scope.organizationId,scope.membershipId],
  };
}

export async function GET(_request: NextRequest, context: Context) {
  let client: import("pg").PoolClient | undefined;
  try {
    const user = await currentUser();
    if (!user) return json({error:"Sign-in required."},401);
    const organizationContext = await currentOrganizationContext().catch(()=>null);
    const role = userRole(user.role,organizationContext?.membershipRole);
    if (!role) return json({error:"Sign-in required."},401);
    const {sessionId}=await context.params;
    if(!UUID.test(sessionId)) return unavailable();
    client=await pool.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const scope=await resolveProjectScope(client,user,role,"share",organizationContext);
    if(!scope){await client.query("ROLLBACK");return json({error:"Session access is unavailable."},403);}
    const condition=sessionCondition(scope,role,scope.kind==="tenant"?"4":"2");
    const result=await client.query(
      `SELECT s.id,s.assignment_id AS "assignmentId",s.organization_id,s.mentor_membership_id,s.learner_membership_id,
        m.full_name AS "mentorName",l.full_name AS "learnerName",
        s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.duration_minutes AS "durationMinutes",s.time_zone AS "timeZone",
        s.meeting_url AS "meetingUrl",s.status,s.created_at AS "createdAt",s.updated_at AS "updatedAt"
       FROM dataquest.dq_mentor_sessions s JOIN dataquest.dq_mentor_learner_assignments a ON a.id=s.assignment_id ${joins(scope)}
       WHERE ${condition.sql} FOR SHARE OF s,a,m,l${scope.kind==="tenant"?",o,mm,lm":""}`,
      scope.kind==="tenant"?[scope.accountId,scope.organizationId,scope.membershipId,sessionId]:[scope.accountId,sessionId]);
    if(!result.rowCount){await client.query("ROLLBACK");return unavailable();}
    const row=result.rows[0];
    const eventIdentity=scope.kind==="tenant"
      ? [row.id,row.organization_id,row.mentor_membership_id,row.learner_membership_id]
      : [row.id,null,null,null];
    const events=await client.query(
      `SELECT id,action,old_starts_at AS "oldStartsAt",new_starts_at AS "newStartsAt",
        old_ends_at AS "oldEndsAt",new_ends_at AS "newEndsAt",old_time_zone AS "oldTimeZone",new_time_zone AS "newTimeZone",
        old_meeting_url AS "oldMeetingUrl",new_meeting_url AS "newMeetingUrl",old_status AS "oldStatus",new_status AS "newStatus",created_at AS "createdAt"
       FROM dataquest.dq_mentor_session_events
       WHERE session_id=$1 AND organization_id IS NOT DISTINCT FROM $2::uuid
         AND mentor_membership_id IS NOT DISTINCT FROM $3::uuid AND learner_membership_id IS NOT DISTINCT FROM $4::uuid
       ORDER BY created_at,id`,eventIdentity);
    await client.query("COMMIT");
    const session={id:row.id,assignmentId:row.assignmentId,mentorName:row.mentorName,learnerName:row.learnerName,
      startsAt:row.startsAt,endsAt:row.endsAt,durationMinutes:row.durationMinutes,timeZone:row.timeZone,
      meetingUrl:row.meetingUrl,status:row.status,createdAt:row.createdAt,updatedAt:row.updatedAt};
    return json({session,events:events.rows});
  } catch {
    if(client) await client.query("ROLLBACK").catch(()=>{});
    return json({error:"Session is temporarily unavailable."},503);
  } finally {client?.release();}
}

export async function PATCH(request: NextRequest, context: Context) {
  if(!isTrustedOrigin(request.headers.get("origin"))) return json({error:"Forbidden."},403);
  let client: import("pg").PoolClient|undefined;
  try {
    const user=await currentUser();
    if(!user) return json({error:"Mentor sign-in required."},401);
    const organizationContext=await currentOrganizationContext().catch(()=>null);
    if(userRole(user.role,organizationContext?.membershipRole)!=="mentor") return json({error:"Mentor sign-in required."},401);
    const {sessionId}=await context.params;
    if(!UUID.test(sessionId)) return unavailable();
    const parsed=await readJsonObject(request,8*1024);
    if(!parsed.ok) return json({error:parsed.error},parsed.status);
    const body=parsed.value;
    if(typeof body.action!=="string") return json({error:"Invalid session action."},400);
    const simple=body.action==="cancel"||body.action==="complete";
    const allowed=simple?["action"]:["action","localStart","timeZone","utcOffset","durationMinutes","meetingUrl"];
    if(!hasOnlyKeys(body,allowed)||(body.action!=="cancel"&&body.action!=="complete"&&body.action!=="reschedule")||
      (body.action==="reschedule"&&!["localStart","timeZone","durationMinutes"].every((key)=>key in body))) return json({error:"Invalid session action."},400);

    client=await pool.connect();
    await client.query("BEGIN");
    const scope=await resolveProjectScope(client,user,"mentor","share",organizationContext);
    if(!scope){await client.query("ROLLBACK");return json({error:"Mentor access is unavailable."},403);}
    const condition=sessionCondition(scope,"mentor",scope.kind==="tenant"?"4":"2");
    const found=await client.query(
      `SELECT s.id,s.assignment_id AS "assignmentId",s.starts_at AS "startsAt",s.ends_at AS "endsAt",
        s.duration_minutes AS "durationMinutes",s.time_zone AS "timeZone",s.meeting_url AS "meetingUrl",s.status,
        s.organization_id,s.mentor_membership_id,s.learner_membership_id
       FROM dataquest.dq_mentor_sessions s JOIN dataquest.dq_mentor_learner_assignments a ON a.id=s.assignment_id ${joins(scope)}
       WHERE ${condition.sql} FOR UPDATE OF s${scope.kind==="tenant"?" FOR SHARE OF a,o,mm,lm,m,l":" FOR SHARE OF a,m,l"}`,
      scope.kind==="tenant"?[scope.accountId,scope.organizationId,scope.membershipId,sessionId]:[scope.accountId,sessionId]);
    if(!found.rowCount){await client.query("ROLLBACK");return unavailable();}
    const old=found.rows[0];
    if(old.status!=="scheduled"){await client.query("ROLLBACK");return json({error:"Only scheduled sessions can be changed."},409);}
    let updated: Record<string,unknown>;
    let action:"rescheduled"|"cancelled"|"completed";
    if(body.action==="cancel"){
      action="cancelled";
      updated=(await client.query(`UPDATE dataquest.dq_mentor_sessions SET status='cancelled',updated_at=now()
        WHERE id=$1 AND organization_id IS NOT DISTINCT FROM $2::uuid AND mentor_membership_id IS NOT DISTINCT FROM $3::uuid
          AND learner_membership_id IS NOT DISTINCT FROM $4::uuid
        RETURNING id,assignment_id AS "assignmentId",starts_at AS "startsAt",ends_at AS "endsAt",duration_minutes AS "durationMinutes",
          time_zone AS "timeZone",meeting_url AS "meetingUrl",status,created_at AS "createdAt",updated_at AS "updatedAt"`,
        [old.id,old.organization_id,old.mentor_membership_id,old.learner_membership_id])).rows[0];
    }else if(body.action==="complete"){
      if(new Date(old.endsAt as string).getTime()>Date.now()){await client.query("ROLLBACK");return json({error:"A session can only be completed after it ends."},409);}
      action="completed";
      updated=(await client.query(`UPDATE dataquest.dq_mentor_sessions SET status='completed',updated_at=now()
        WHERE id=$1 AND organization_id IS NOT DISTINCT FROM $2::uuid AND mentor_membership_id IS NOT DISTINCT FROM $3::uuid
          AND learner_membership_id IS NOT DISTINCT FROM $4::uuid
        RETURNING id,assignment_id AS "assignmentId",starts_at AS "startsAt",ends_at AS "endsAt",duration_minutes AS "durationMinutes",
          time_zone AS "timeZone",meeting_url AS "meetingUrl",status,created_at AS "createdAt",updated_at AS "updatedAt"`,
        [old.id,old.organization_id,old.mentor_membership_id,old.learner_membership_id])).rows[0];
    }else{
      action="rescheduled";
      const booking=validateBooking({localStart:body.localStart,timeZone:body.timeZone,utcOffset:body.utcOffset,durationMinutes:body.durationMinutes,
        meetingUrl:Object.hasOwn(body,"meetingUrl")?body.meetingUrl:old.meetingUrl});
      if(!booking.ok){await client.query("ROLLBACK");return json({error:booking.error},400);}
      updated=(await client.query(`UPDATE dataquest.dq_mentor_sessions SET starts_at=$2,ends_at=$3,duration_minutes=$4,time_zone=$5,meeting_url=$6,updated_at=now()
        WHERE id=$1 AND organization_id IS NOT DISTINCT FROM $7::uuid AND mentor_membership_id IS NOT DISTINCT FROM $8::uuid
          AND learner_membership_id IS NOT DISTINCT FROM $9::uuid
        RETURNING id,assignment_id AS "assignmentId",starts_at AS "startsAt",ends_at AS "endsAt",duration_minutes AS "durationMinutes",
          time_zone AS "timeZone",meeting_url AS "meetingUrl",status,created_at AS "createdAt",updated_at AS "updatedAt"`,
        [old.id,booking.startsAt,booking.endsAt,booking.durationMinutes,booking.timeZone,booking.meetingUrl,old.organization_id,old.mentor_membership_id,old.learner_membership_id])).rows[0];
    }
    await client.query(
      `INSERT INTO dataquest.dq_mentor_session_events
        (session_id,actor_id,action,old_starts_at,new_starts_at,old_ends_at,new_ends_at,old_time_zone,new_time_zone,
         old_meeting_url,new_meeting_url,old_status,new_status,organization_id,mentor_membership_id,learner_membership_id,actor_membership_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [old.id,scope.accountId,action,old.startsAt,updated.startsAt,old.endsAt,updated.endsAt,old.timeZone,updated.timeZone,
        old.meetingUrl,updated.meetingUrl,old.status,updated.status,old.organization_id,old.mentor_membership_id,old.learner_membership_id,
        scope.kind==="tenant"?scope.membershipId:null]);
    await client.query("COMMIT");
    return json({session:updated});
  }catch(error){
    if(client) await client.query("ROLLBACK").catch(()=>{});
    if((error as {code?:string}).code==="23P01") return json({error:"This time conflicts with another scheduled session."},409);
    if((error as {code?:string}).code==="22023") return json({error:"Session time must be at least 15 minutes away and within 90 days."},400);
    return json({error:"Session could not be updated."},503);
  }finally{client?.release();}
}
