import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentOrganizationContext, currentUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { readJsonObject } from "@/lib/request-body";
import { resolveProjectScope } from "@/lib/project-scope";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Mentor sign-in required." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const organizationContext = await currentOrganizationContext().catch(() => null);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const scope = await resolveProjectScope(client, user, "mentor", "share", organizationContext);
    if (!scope) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Mentor sign-in required." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    }
    const result = scope.kind === "tenant"
      ? await client.query(
        `SELECT l.email,l.full_name,progress.last_active_at,
                COALESCE(progress.days_started,0)::int AS days_started,
                COALESCE(progress.days_completed,0)::int AS days_completed,
                COALESCE(xp.verified_xp,0)::int AS verified_xp,
                COALESCE(progress.historical_xp,0)::int AS historical_xp
         FROM dataquest.dq_mentor_learner_assignments a
         JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.account_status='active'
         JOIN dataquest.dq_organization_memberships learner_membership
           ON learner_membership.id=a.learner_membership_id AND learner_membership.organization_id=a.organization_id
            AND learner_membership.learner_id=a.learner_id AND learner_membership.role='student' AND learner_membership.status='active'
         JOIN dataquest.dq_organizations organization ON organization.id=a.organization_id AND organization.status='approved'
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS days_started,
                  COUNT(*) FILTER (WHERE p.status='completed')::int AS days_completed,
                  COALESCE(SUM(p.xp_earned),0)::int AS historical_xp,
                  MAX(p.updated_at) AS last_active_at
             FROM dataquest.dq_day_progress p
            WHERE p.learner_id=l.id AND p.organization_id=a.organization_id
              AND p.learner_membership_id=a.learner_membership_id
         ) progress ON true
         LEFT JOIN LATERAL (
           SELECT COALESCE(SUM(x.xp_amount),0)::int AS verified_xp
             FROM dataquest.dq_xp_awards x
            WHERE x.learner_id=l.id AND x.organization_id=a.organization_id
              AND x.learner_membership_id=a.learner_membership_id
         ) xp ON true
         WHERE a.mentor_id=$1 AND a.organization_id=$2 AND a.mentor_membership_id=$3
           AND a.learner_membership_id=learner_membership.id
         ORDER BY progress.last_active_at DESC NULLS LAST LIMIT 100`,
        [scope.accountId, scope.organizationId, scope.membershipId],
      )
      : await client.query(
        `SELECT l.email,l.full_name,l.last_active_at,
                COALESCE(progress.days_started,0)::int AS days_started,
                COALESCE(progress.days_completed,0)::int AS days_completed,
                COALESCE(xp.verified_xp,0)::int AS verified_xp,
                COALESCE(progress.historical_xp,0)::int AS historical_xp
         FROM dataquest.dq_mentor_learner_assignments a
         JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.role='student' AND l.account_status='active'
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS days_started,
                  COUNT(*) FILTER (WHERE p.status='completed')::int AS days_completed,
                  COALESCE(SUM(p.xp_earned),0)::int AS historical_xp
             FROM dataquest.dq_day_progress p
            WHERE p.learner_id=l.id AND p.organization_id IS NULL AND p.learner_membership_id IS NULL
         ) progress ON true
         LEFT JOIN LATERAL (
           SELECT COALESCE(SUM(x.xp_amount),0)::int AS verified_xp
             FROM dataquest.dq_xp_awards x
            WHERE x.learner_id=l.id AND x.organization_id IS NULL AND x.learner_membership_id IS NULL
         ) xp ON true
         WHERE a.mentor_id=$1 AND a.organization_id IS NULL
           AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
         ORDER BY l.last_active_at DESC LIMIT 100`,
        [scope.accountId],
      );
    await client.query("COMMIT");
    return NextResponse.json({ learners: result.rows, updatedAt: new Date().toISOString() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "Mentor dashboard is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  } finally { client.release(); }
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Mentor sign-in required." }, { status: 401 });
    const parsed = await readJsonObject(request, 8 * 1024);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    const body = parsed.value;
    if (body.action === "approve") return NextResponse.json({ error: "Account approval is unavailable to mentor accounts." }, { status: 403 });
    if (Object.keys(body).sort().join(",") !== "learnerEmail,note" || typeof body.learnerEmail !== "string" || typeof body.note !== "string") {
      return NextResponse.json({ error: "Only learnerEmail and note are accepted." }, { status: 400 });
    }
    const learnerEmail = body.learnerEmail.trim().toLowerCase();
    const note = body.note.trim();
    if (!learnerEmail || learnerEmail.length > 320 || note.length < 1 || note.length > 2000) return NextResponse.json({ error: "Learner and note are required." }, { status: 400 });

    const organizationContext = await currentOrganizationContext().catch(() => null);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveProjectScope(client, user, "mentor", "update", organizationContext);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Learner is unavailable." }, { status: 404 });
      }
      const target = scope.kind === "tenant"
        ? await client.query(
          `SELECT l.id,a.id AS assignment_id,a.learner_membership_id
             FROM dataquest.dq_learners l
             JOIN dataquest.dq_mentor_learner_assignments a ON a.learner_id=l.id AND a.mentor_id=$2
               AND a.organization_id=$3 AND a.mentor_membership_id=$4
             JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
               AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
               AND lm.role='student' AND lm.status='active'
             JOIN dataquest.dq_organizations o ON o.id=a.organization_id AND o.status='approved'
            WHERE lower(l.email)=$1 AND l.account_status='active'
            FOR SHARE OF l,a,lm,o`,
          [learnerEmail, scope.accountId, scope.organizationId, scope.membershipId],
        )
        : await client.query(
          `SELECT l.id,a.id AS assignment_id
             FROM dataquest.dq_learners l
             JOIN dataquest.dq_mentor_learner_assignments a ON a.learner_id=l.id AND a.mentor_id=$2
            WHERE lower(l.email)=$1 AND l.role='student' AND l.account_status='active'
              AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
            FOR KEY SHARE OF l,a`,
          [learnerEmail, scope.accountId],
        );
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Learner is unavailable." }, { status: 404 });
      }
      const saved = scope.kind === "tenant"
        ? await client.query(
          `INSERT INTO dataquest.dq_mentor_notes (learner_id,mentor_email,note,organization_id,learner_membership_id,mentor_membership_id,mentor_id,assignment_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,created_at`,
          [target.rows[0].id,user.email,note,scope.organizationId,target.rows[0].learner_membership_id,scope.membershipId,scope.accountId,target.rows[0].assignment_id],
        )
        : await client.query(
          `INSERT INTO dataquest.dq_mentor_notes (learner_id,mentor_email,note) VALUES ($1,$2,$3) RETURNING id,created_at`,
          [target.rows[0].id, user.email, note],
        );
      await client.query("COMMIT");
      return NextResponse.json({ note: saved.rows[0] }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: "Could not save mentor note." }, { status: 503 });
    } finally { client.release(); }
  } catch {
    return NextResponse.json({ error: "Could not save mentor note." }, { status: 503 });
  }
}
