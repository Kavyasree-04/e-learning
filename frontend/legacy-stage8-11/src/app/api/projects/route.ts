import { NextRequest, NextResponse } from "next/server";
import { currentOrganizationContext, currentUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { pool } from "@/lib/db";
import { readJsonObject } from "@/lib/request-body";
import { findProject, normalizeHttpsUrl, projects } from "@/lib/projects";
import { resolveProjectScope } from "@/lib/project-scope";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const organizationContext = await currentOrganizationContext().catch(() => null);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const scope = await resolveProjectScope(client, user, "student", "share", organizationContext);
    if (!scope) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Student sign-in required." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    }
    const rows = await client.query(
      `SELECT s.id AS submission_id, s.project_day, s.status, s.current_version, s.created_at, s.updated_at,
        v.id AS version_id, v.version_number, v.title, v.description, v.github_url, v.demo_url, v.submitted_at,
        COALESCE((SELECT json_agg(json_build_object('id', r.id, 'decision', r.decision, 'comments', r.comments,
          'createdAt', r.created_at, 'mentorName', mentor.full_name) ORDER BY r.created_at DESC)
          FROM dataquest.dq_project_reviews r JOIN dataquest.dq_learners mentor ON mentor.id=r.mentor_id
          WHERE r.submission_id=s.id AND r.submission_version_id=v.id
            AND r.organization_id IS NOT DISTINCT FROM s.organization_id
            AND r.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id), '[]'::json) AS reviews
       FROM dataquest.dq_project_submissions s
       JOIN dataquest.dq_project_submission_versions v ON v.submission_id=s.id
        AND v.organization_id IS NOT DISTINCT FROM s.organization_id
        AND v.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id
        AND v.learner_id IS NOT DISTINCT FROM s.learner_id
       WHERE ${scope.kind === "tenant"
         ? "s.learner_id=$1 AND s.organization_id=$2 AND s.learner_membership_id=$3"
         : "s.learner_id=$1 AND s.organization_id IS NULL AND s.learner_membership_id IS NULL"}
       ORDER BY s.project_day, v.version_number DESC`,
      scope.kind === "tenant" ? [scope.accountId, scope.organizationId, scope.membershipId] : [scope.accountId],
    );
    await client.query("COMMIT");
    const grouped = new Map<number, { id: string; status: string; currentVersion: number; createdAt: string; updatedAt: string; versions: unknown[] }>();
    for (const row of rows.rows) {
      let submission = grouped.get(row.project_day);
      if (!submission) {
        submission = { id: row.submission_id, status: row.status, currentVersion: row.current_version, createdAt: row.created_at, updatedAt: row.updated_at, versions: [] };
        grouped.set(row.project_day, submission);
      }
      submission.versions.push({ id: row.version_id, version: row.version_number, title: row.title, description: row.description,
        githubUrl: row.github_url, demoUrl: row.demo_url, submittedAt: row.submitted_at, reviews: row.reviews });
    }
    return NextResponse.json({ projects: projects.map((project) => ({ ...project, submission: grouped.get(project.day) ?? null })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "Project data is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  } finally { client.release(); }
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
    const parsed = await readJsonObject(request, 16 * 1024);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    const body = parsed.value;
    if (Object.keys(body).sort().join(",") !== "description,demoUrl,githubUrl,projectId,title") return NextResponse.json({ error: "Unexpected submission fields." }, { status: 400 });
    const project = findProject(body.projectId);
    if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    if (typeof body.title !== "string" || body.title.trim().length < 1 || body.title.trim().length > 160 ||
        typeof body.description !== "string" || body.description.trim().length < 1 || body.description.trim().length > 10000) {
      return NextResponse.json({ error: "Enter a title and a description within the allowed lengths." }, { status: 400 });
    }
    const githubUrl = normalizeHttpsUrl(body.githubUrl, "github");
    const demoUrl = body.demoUrl === "" || body.demoUrl === null ? null : normalizeHttpsUrl(body.demoUrl, "demo");
    if (!githubUrl || (body.demoUrl !== "" && body.demoUrl !== null && !demoUrl)) return NextResponse.json({ error: "Use a valid HTTPS GitHub repository URL and optional HTTPS demo URL." }, { status: 400 });

    const organizationContext = await currentOrganizationContext().catch(() => null);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveProjectScope(client, user, "student", "update", organizationContext);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Student sign-in required." }, { status: 403 });
      }
      if (scope.kind === "tenant") {
        await client.query(
          `INSERT INTO dataquest.dq_project_submissions (learner_id, project_day, organization_id, learner_membership_id)
           VALUES ($1,$2,$3,$4) ON CONFLICT (organization_id, learner_membership_id, project_day)
           WHERE organization_id IS NOT NULL DO NOTHING`,
          [scope.accountId, project.day, scope.organizationId, scope.membershipId],
        );
      } else {
        await client.query(
          `INSERT INTO dataquest.dq_project_submissions (learner_id, project_day)
           VALUES ($1,$2) ON CONFLICT (learner_id, project_day) WHERE organization_id IS NULL DO NOTHING`,
          [scope.accountId, project.day],
        );
      }
      const predicate = scope.kind === "tenant"
        ? "learner_id=$1 AND project_day=$2 AND organization_id=$3 AND learner_membership_id=$4"
        : "learner_id=$1 AND project_day=$2 AND organization_id IS NULL AND learner_membership_id IS NULL";
      const params = scope.kind === "tenant" ? [scope.accountId, project.day, scope.organizationId, scope.membershipId] : [scope.accountId, project.day];
      const locked = await client.query(`SELECT id,status,current_version FROM dataquest.dq_project_submissions WHERE ${predicate} FOR UPDATE`, params);
      const submission = locked.rows[0];
      if (!submission) throw new Error("Submission could not be resolved.");
      const exists = await client.query(
        `SELECT 1 FROM dataquest.dq_project_submission_versions
         WHERE submission_id=$1 AND version_number=$2
           AND organization_id IS NOT DISTINCT FROM $3::uuid
           AND learner_membership_id IS NOT DISTINCT FROM $4::uuid
           AND learner_id IS NOT DISTINCT FROM $5::uuid`,
        [submission.id, submission.current_version, scope.kind === "tenant" ? scope.organizationId : null,
          scope.kind === "tenant" ? scope.membershipId : null, scope.kind === "tenant" ? scope.accountId : null],
      );
      const isResubmission = submission.status === "changes_requested" && exists.rowCount === 1;
      if (!isResubmission && (submission.status !== "submitted" || exists.rowCount !== 0 || submission.current_version !== 1)) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "This project cannot be resubmitted in its current state." }, { status: 409 });
      }
      const versionNumber = isResubmission ? submission.current_version + 1 : 1;
      if (isResubmission) {
        await client.query(`UPDATE dataquest.dq_project_submissions SET current_version=$2,status='submitted',updated_at=now() WHERE id=$1 AND ${scope.kind === "tenant" ? "organization_id=$3 AND learner_membership_id=$4" : "organization_id IS NULL AND learner_membership_id IS NULL"}`,
          scope.kind === "tenant" ? [submission.id, versionNumber, scope.organizationId, scope.membershipId] : [submission.id, versionNumber]);
      }
      const saved = await client.query(
        scope.kind === "tenant"
          ? `INSERT INTO dataquest.dq_project_submission_versions (submission_id,version_number,title,description,github_url,demo_url,organization_id,learner_membership_id,learner_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,version_number,submitted_at`
          : `INSERT INTO dataquest.dq_project_submission_versions (submission_id,version_number,title,description,github_url,demo_url)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,version_number,submitted_at`,
        scope.kind === "tenant"
          ? [submission.id, versionNumber, body.title.trim(), body.description.trim(), githubUrl, demoUrl, scope.organizationId, scope.membershipId, scope.accountId]
          : [submission.id, versionNumber, body.title.trim(), body.description.trim(), githubUrl, demoUrl],
      );
      await client.query("COMMIT");
      return NextResponse.json({ submissionId: submission.id, status: "submitted", version: saved.rows[0] }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      const code = (error as { code?: string }).code;
      if (code === "23505") return NextResponse.json({ error: "A submission already exists for this project." }, { status: 409 });
      return NextResponse.json({ error: "Submission could not be saved." }, { status: 503 });
    } finally { client.release(); }
  } catch {
    return NextResponse.json({ error: "Submission could not be saved." }, { status: 503 });
  }
}
