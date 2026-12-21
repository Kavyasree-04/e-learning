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
const permittedRole = (userRole: string, membershipRole?: string): ProjectRole | null => {
  const role = membershipRole ?? userRole;
  return role === "student" || role === "mentor" ? role : null;
};

function tenantSessionFilter(scope: ProjectScope, alias = "s", assignmentAlias = "a") {
  if (scope.kind === "legacy") return {
    sql: `${alias}.organization_id IS NULL AND ${alias}.mentor_membership_id IS NULL AND ${alias}.learner_membership_id IS NULL
      AND ${assignmentAlias}.organization_id IS NULL AND ${assignmentAlias}.mentor_membership_id IS NULL AND ${assignmentAlias}.learner_membership_id IS NULL`,
    values: [scope.accountId],
  };
  return {
    sql: `${alias}.organization_id=$2 AND ${alias}.mentor_membership_id=${assignmentAlias}.mentor_membership_id
      AND ${alias}.learner_membership_id=${assignmentAlias}.learner_membership_id
      AND ${assignmentAlias}.organization_id=$2 AND o.status='approved'
      AND mm.status='active' AND mm.role='mentor' AND lm.status='active' AND lm.role='student'
      AND mentor.account_status='active' AND learner.account_status='active'`,
    values: [scope.accountId, scope.organizationId, scope.membershipId],
  };
}

export async function GET() {
  let client: import("pg").PoolClient | undefined;
  try {
    const user = await currentUser();
    if (!user) return json({ error: "Sign-in required." }, 401);
    const context = await currentOrganizationContext().catch(() => null);
    const role = permittedRole(user.role, context?.membershipRole);
    if (!role) return json({ error: "Sign-in required." }, 401);
    client = await pool.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const scope = await resolveProjectScope(client, user, role, "share", context);
    if (!scope) { await client.query("ROLLBACK"); return json({ error: "Session access is unavailable." }, 403); }

    let sessions;
    let assignments = { rows: [] as unknown[] };
    if (scope.kind === "legacy") {
      sessions = await client.query(
        `SELECT s.id,s.assignment_id AS "assignmentId",${role === "mentor" ? "l.full_name" : "m.full_name"} AS "${role === "mentor" ? "learnerName" : "mentorName"}",
          s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.duration_minutes AS "durationMinutes",s.time_zone AS "timeZone",
          s.meeting_url AS "meetingUrl",s.status,s.created_at AS "createdAt",s.updated_at AS "updatedAt"
         FROM dataquest.dq_mentor_sessions s JOIN dataquest.dq_mentor_learner_assignments a ON a.id=s.assignment_id
         JOIN dataquest.dq_learners m ON m.id=s.mentor_id JOIN dataquest.dq_learners l ON l.id=s.learner_id
         WHERE ${tenantSessionFilter(scope).sql} AND s.${role === "mentor" ? "mentor_id" : "learner_id"}=$1
         ORDER BY s.starts_at DESC,s.id DESC`, [scope.accountId]);
      if (role === "mentor") assignments = await client.query(
        `SELECT a.id AS "assignmentId",l.full_name AS "learnerName"
         FROM dataquest.dq_mentor_learner_assignments a JOIN dataquest.dq_learners l ON l.id=a.learner_id
         WHERE a.mentor_id=$1 AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL
           AND a.learner_membership_id IS NULL AND l.role='student' AND l.account_status='active' ORDER BY l.full_name`, [scope.accountId]);
    } else {
      const tenantJoins = `JOIN dataquest.dq_organizations o ON o.id=a.organization_id
        JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
        JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
        JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id JOIN dataquest.dq_learners learner ON learner.id=a.learner_id`;
      sessions = await client.query(
        `SELECT s.id,s.assignment_id AS "assignmentId",${role === "mentor" ? "learner.full_name" : "mentor.full_name"} AS "${role === "mentor" ? "learnerName" : "mentorName"}",
          s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.duration_minutes AS "durationMinutes",s.time_zone AS "timeZone",
          s.meeting_url AS "meetingUrl",s.status,s.created_at AS "createdAt",s.updated_at AS "updatedAt"
         FROM dataquest.dq_mentor_sessions s JOIN dataquest.dq_mentor_learner_assignments a ON a.id=s.assignment_id ${tenantJoins}
         WHERE ${tenantSessionFilter(scope).sql} AND s.${role === "mentor" ? "mentor_membership_id" : "learner_membership_id"}=$3
         ORDER BY s.starts_at DESC,s.id DESC`, [scope.accountId,scope.organizationId,scope.membershipId]);
      if (role === "mentor") assignments = await client.query(
        `SELECT a.id AS "assignmentId",learner.full_name AS "learnerName"
         FROM dataquest.dq_mentor_learner_assignments a ${tenantJoins}
         WHERE a.organization_id=$1 AND a.mentor_membership_id=$2 AND o.status='approved'
           AND mm.status='active' AND mm.role='mentor' AND lm.status='active' AND lm.role='student'
           AND mentor.account_status='active' AND learner.account_status='active' ORDER BY learner.full_name`,
        [scope.organizationId,scope.membershipId]);
    }
    await client.query("COMMIT");
    return json({ sessions: sessions.rows, assignments: role === "mentor" ? assignments.rows : [] });
  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return json({ error: "Sessions are temporarily unavailable." }, 503);
  } finally { client?.release(); }
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return json({ error: "Forbidden." }, 403);
  let client: import("pg").PoolClient | undefined;
  try {
    const user = await currentUser();
    if (!user) return json({ error: "Mentor sign-in required." }, 401);
    const context = await currentOrganizationContext().catch(() => null);
    if (permittedRole(user.role, context?.membershipRole) !== "mentor") return json({ error: "Mentor sign-in required." }, 401);
    const parsed = await readJsonObject(request, 8 * 1024);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const body = parsed.value;
    const allowed = ["assignmentId","localStart","timeZone","utcOffset","durationMinutes","meetingUrl"] as const;
    if (!hasOnlyKeys(body,allowed) || !["assignmentId","localStart","timeZone","durationMinutes"].every((key)=>key in body) || typeof body.assignmentId!=="string" || !UUID.test(body.assignmentId)) {
      return json({ error: "Invalid session request." },400);
    }
    client = await pool.connect();
    await client.query("BEGIN");
    const scope = await resolveProjectScope(client,user,"mentor","share",context);
    if (!scope) { await client.query("ROLLBACK"); return json({ error: "Mentor access is unavailable." },403); }
    const assignment = scope.kind === "tenant"
      ? await client.query(
        `SELECT a.id,a.mentor_id,a.learner_id,a.organization_id,a.mentor_membership_id,a.learner_membership_id
         FROM dataquest.dq_mentor_learner_assignments a
         JOIN dataquest.dq_organizations o ON o.id=a.organization_id
         JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
         JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
         JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id JOIN dataquest.dq_learners learner ON learner.id=a.learner_id
         WHERE a.id=$1 AND a.organization_id=$2 AND a.mentor_id=$3 AND a.mentor_membership_id=$4
           AND o.status='approved' AND mm.role='mentor' AND mm.status='active' AND lm.role='student' AND lm.status='active'
           AND mentor.account_status='active' AND learner.account_status='active'
         FOR SHARE OF a,o,mm,lm,mentor,learner`,[body.assignmentId,scope.organizationId,scope.accountId,scope.membershipId])
      : await client.query(
        `SELECT a.id,a.mentor_id,a.learner_id,NULL::uuid AS organization_id,NULL::uuid AS mentor_membership_id,NULL::uuid AS learner_membership_id
         FROM dataquest.dq_mentor_learner_assignments a
         JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id AND mentor.role='mentor' AND mentor.account_status='active'
         JOIN dataquest.dq_learners learner ON learner.id=a.learner_id AND learner.role='student' AND learner.account_status='active'
         WHERE a.id=$1 AND a.mentor_id=$2 AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
         FOR SHARE OF a,mentor,learner`,[body.assignmentId,scope.accountId]);
    if (!assignment.rowCount) { await client.query("ROLLBACK"); return unavailable(); }
    const booking = validateBooking({localStart:body.localStart,timeZone:body.timeZone,utcOffset:body.utcOffset,durationMinutes:body.durationMinutes,meetingUrl:body.meetingUrl});
    if (!booking.ok) { await client.query("ROLLBACK"); return json({ error: booking.error },400); }
    const a = assignment.rows[0];
    const saved = await client.query(
      `INSERT INTO dataquest.dq_mentor_sessions
        (assignment_id,mentor_id,learner_id,starts_at,ends_at,duration_minutes,time_zone,meeting_url,status,organization_id,mentor_membership_id,learner_membership_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'scheduled',$9,$10,$11)
       RETURNING id,assignment_id AS "assignmentId",starts_at AS "startsAt",ends_at AS "endsAt",duration_minutes AS "durationMinutes",
         time_zone AS "timeZone",meeting_url AS "meetingUrl",status,created_at AS "createdAt",updated_at AS "updatedAt"`,
      [a.id,a.mentor_id,a.learner_id,booking.startsAt,booking.endsAt,booking.durationMinutes,booking.timeZone,booking.meetingUrl,a.organization_id,a.mentor_membership_id,a.learner_membership_id]);
    const session = saved.rows[0];
    await client.query(
      `INSERT INTO dataquest.dq_mentor_session_events
        (session_id,actor_id,action,new_starts_at,new_ends_at,new_time_zone,new_meeting_url,new_status,organization_id,mentor_membership_id,learner_membership_id,actor_membership_id)
       VALUES ($1,$2,'created',$3,$4,$5,$6,'scheduled',$7,$8,$9,$10)`,
      [session.id,scope.accountId,session.startsAt,session.endsAt,session.timeZone,session.meetingUrl,a.organization_id,a.mentor_membership_id,a.learner_membership_id,scope.kind==='tenant'?scope.membershipId:null]);
    await client.query("COMMIT");
    return json({session},201);
  } catch(error) {
    if(client) await client.query("ROLLBACK").catch(()=>{});
    if((error as {code?:string}).code==="23P01") return json({error:"This time conflicts with another scheduled session."},409);
    if((error as {code?:string}).code==="22023") return json({error:"Session time must be at least 15 minutes away and within 90 days."},400);
    return json({error:"Session could not be created."},503);
  } finally {client?.release();}
}
