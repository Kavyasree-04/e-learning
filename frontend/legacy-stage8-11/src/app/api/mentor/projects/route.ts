import { NextRequest, NextResponse } from "next/server";
import { currentOrganizationContext, currentUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { pool } from "@/lib/db";
import { readJsonObject } from "@/lib/request-body";
import { resolveProjectScope } from "@/lib/project-scope";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    const tenant = scope.kind === "tenant";
    const result = await client.query(
      `SELECT s.id AS submission_id,s.project_day,s.status,s.current_version,s.created_at,s.updated_at,
        l.id AS learner_id,l.full_name AS learner_name,l.email AS learner_email,
        v.id AS version_id,v.version_number,v.title,v.description,v.github_url,v.demo_url,v.submitted_at,
        a.id AS assignment_id,a.mentor_membership_id,a.learner_membership_id,
        COALESCE((SELECT json_agg(json_build_object('id',r.id,'decision',r.decision,'comments',r.comments,
          'createdAt',r.created_at,'mentorName',reviewer.full_name) ORDER BY r.created_at DESC)
          FROM dataquest.dq_project_reviews r JOIN dataquest.dq_learners reviewer ON reviewer.id=r.mentor_id
          WHERE r.submission_id=s.id AND r.organization_id IS NOT DISTINCT FROM s.organization_id
            AND r.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id), '[]'::json) AS reviews
       FROM dataquest.dq_mentor_learner_assignments a
       JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.account_status='active'
       ${tenant ? `JOIN dataquest.dq_organization_memberships learner_membership
         ON learner_membership.id=a.learner_membership_id AND learner_membership.organization_id=a.organization_id
          AND learner_membership.learner_id=a.learner_id AND learner_membership.role='student' AND learner_membership.status='active'
       JOIN dataquest.dq_organizations organization ON organization.id=a.organization_id AND organization.status='approved'` : ""}
       JOIN dataquest.dq_project_submissions s ON s.learner_id=l.id
        AND s.organization_id IS NOT DISTINCT FROM a.organization_id
        AND s.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
       JOIN dataquest.dq_project_submission_versions v ON v.submission_id=s.id AND v.version_number=s.current_version
        AND v.organization_id IS NOT DISTINCT FROM s.organization_id
        AND v.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id
        AND v.learner_id IS NOT DISTINCT FROM s.learner_id
       WHERE ${tenant
         ? "a.mentor_id=$1 AND a.organization_id=$2 AND a.mentor_membership_id=$3 AND a.learner_membership_id=s.learner_membership_id"
         : "a.mentor_id=$1 AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND l.role='student'"}
       ORDER BY s.updated_at DESC`,
      tenant ? [scope.accountId, scope.organizationId, scope.membershipId] : [scope.accountId],
    );
    await client.query("COMMIT");
    return NextResponse.json({ submissions: result.rows }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "Project review queue is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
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
    if (Object.keys(body).sort().join(",") !== "comments,decision,submissionId" ||
        typeof body.submissionId !== "string" || !uuid.test(body.submissionId) ||
        !["approved", "changes_requested", "rejected"].includes(String(body.decision)) ||
        typeof body.comments !== "string" || body.comments.trim().length < 1 || body.comments.trim().length > 5000) {
      return NextResponse.json({ error: "A valid decision, submission and review comment are required." }, { status: 400 });
    }
    const organizationContext = await currentOrganizationContext().catch(() => null);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveProjectScope(client, user, "mentor", "update", organizationContext);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Submission not found." }, { status: 404 });
      }
      const tenant = scope.kind === "tenant";
      const found = tenant
        ? await client.query(
          `SELECT s.id,s.status,s.current_version,v.id AS version_id,a.id AS assignment_id,
                  a.mentor_membership_id,a.learner_membership_id,s.learner_id
           FROM dataquest.dq_project_submissions s
           JOIN dataquest.dq_mentor_learner_assignments a ON a.learner_id=s.learner_id AND a.mentor_id=$2
             AND a.organization_id=$3 AND a.mentor_membership_id=$4 AND a.learner_membership_id=s.learner_membership_id
           JOIN dataquest.dq_organization_memberships learner_membership ON learner_membership.id=a.learner_membership_id
             AND learner_membership.organization_id=a.organization_id AND learner_membership.learner_id=a.learner_id
             AND learner_membership.role='student' AND learner_membership.status='active'
           JOIN dataquest.dq_organizations organization ON organization.id=a.organization_id AND organization.status='approved'
           JOIN dataquest.dq_learners l ON l.id=s.learner_id AND l.account_status='active'
           JOIN dataquest.dq_project_submission_versions v ON v.submission_id=s.id AND v.version_number=s.current_version
             AND v.organization_id=s.organization_id AND v.learner_membership_id=s.learner_membership_id
           WHERE s.id=$1 AND s.organization_id=$3 AND s.learner_membership_id=a.learner_membership_id
           FOR UPDATE OF s,a`,
          [body.submissionId, scope.accountId, scope.organizationId, scope.membershipId],
        )
        : await client.query(
          `SELECT s.id,s.status,s.current_version,v.id AS version_id,a.id AS assignment_id,
                  a.mentor_membership_id,a.learner_membership_id,s.learner_id
           FROM dataquest.dq_project_submissions s
           JOIN dataquest.dq_mentor_learner_assignments a ON a.learner_id=s.learner_id AND a.mentor_id=$2
             AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
           JOIN dataquest.dq_learners l ON l.id=s.learner_id AND l.role='student' AND l.account_status='active'
           JOIN dataquest.dq_project_submission_versions v ON v.submission_id=s.id AND v.version_number=s.current_version
             AND v.organization_id IS NULL AND v.learner_membership_id IS NULL
           WHERE s.id=$1 AND s.organization_id IS NULL AND s.learner_membership_id IS NULL
           FOR UPDATE OF s,a`,
          [body.submissionId, scope.accountId],
        );
      if (!found.rowCount) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Submission not found." }, { status: 404 });
      }
      const current = found.rows[0];
      if (current.status !== "submitted") {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "This submission version has already been reviewed." }, { status: 409 });
      }
      await client.query(
        tenant
          ? `INSERT INTO dataquest.dq_project_reviews (submission_id,submission_version_id,mentor_id,decision,comments,organization_id,learner_membership_id,learner_id,mentor_membership_id,assignment_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`
          : `INSERT INTO dataquest.dq_project_reviews (submission_id,submission_version_id,mentor_id,decision,comments)
             VALUES ($1,$2,$3,$4,$5)`,
        tenant
          ? [current.id,current.version_id,scope.accountId,body.decision,body.comments.trim(),scope.organizationId,current.learner_membership_id,current.learner_id,scope.membershipId,current.assignment_id]
          : [current.id,current.version_id,scope.accountId,body.decision,body.comments.trim()],
      );
      await client.query(
        `UPDATE dataquest.dq_project_submissions SET status=$2,updated_at=now() WHERE id=$1 ${tenant ? "AND organization_id=$3 AND learner_membership_id=$4" : "AND organization_id IS NULL AND learner_membership_id IS NULL"}`,
        tenant ? [current.id,body.decision,scope.organizationId,current.learner_membership_id] : [current.id,body.decision],
      );
      await client.query("COMMIT");
      return NextResponse.json({ submissionId: current.id, status: body.decision }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: "Review could not be saved." }, { status: 503 });
    } finally { client.release(); }
  } catch {
    return NextResponse.json({ error: "Review could not be saved." }, { status: 503 });
  }
}
