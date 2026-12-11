import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import { currentOrganizationContext, currentUser, hashToken, SESSION_COOKIE } from "@/lib/auth";
import courseData from "@/data/course.json";
import { isTrustedOrigin } from "@/lib/csrf";

export const runtime = "nodejs";

type CourseDay = { day: number };
const courseDays = courseData as CourseDay[];
const MAX_TASK_RESPONSE_LENGTH = 12_000;
const MAX_REQUEST_BODY_BYTES = 96 * 1024;

type ParsedRequestBody =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413; error: string };

type ProgressScope =
  | { kind: "legacy"; learnerId: string }
  | { kind: "tenant"; learnerId: string; membershipId: string; organizationId: string };

async function readBoundedJson(request: NextRequest): Promise<ParsedRequestBody> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > MAX_REQUEST_BODY_BYTES) {
    return { ok: false, status: 413, error: "Progress request body is too large." };
  }

  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400, error: "A valid JSON request body is required." };
  let size = 0;
  let text = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 413, error: "Progress request body is too large." };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: "A valid JSON request body is required." };
  } finally {
    reader.releaseLock();
  }
}

async function resolveProgressScope(
  client: PoolClient,
  request: NextRequest,
  user: { id: string; role: string },
  context: Awaited<ReturnType<typeof currentOrganizationContext>>,
): Promise<ProgressScope | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await client.query(
    `SELECT s.active_membership_id
     FROM dataquest.dq_auth_sessions s
     JOIN dataquest.dq_learners l ON l.id = s.learner_id
     WHERE s.token_hash = $1 AND s.learner_id = $2
       AND s.expires_at > now() AND l.account_status = 'active'
     FOR SHARE OF s, l`,
    [hashToken(token), user.id],
  );
  if (!session.rowCount) return null;

  const selectedMembershipId = session.rows[0].active_membership_id as string | null;
  if (!selectedMembershipId) {
    if (context || user.role !== "student") return null;
    return { kind: "legacy", learnerId: user.id };
  }
  if (!context || context.membershipId !== selectedMembershipId || context.id !== user.id) return null;

  const membership = await client.query(
    `SELECT m.id, m.organization_id, m.role
     FROM dataquest.dq_organization_memberships m
     JOIN dataquest.dq_organizations o ON o.id = m.organization_id
     WHERE m.id = $1 AND m.learner_id = $2
       AND m.status = 'active' AND m.role = 'student' AND o.status = 'approved'
     FOR SHARE OF m, o`,
    [selectedMembershipId, user.id],
  );
  const row = membership.rows[0];
  if (!row || row.id !== context.membershipId || row.organization_id !== context.organizationId || context.membershipRole !== "student") return null;
  return { kind: "tenant", learnerId: user.id, membershipId: row.id, organizationId: row.organization_id };
}

export async function GET(request: NextRequest) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
    const context = await currentOrganizationContext();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveProgressScope(client, request, user, context);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Student membership is unavailable." }, { status: 403 });
      }
      const tenant = scope.kind === "tenant";
      const progress = await client.query(
        tenant
          ? `SELECT d.day_number AS day, d.status, d.task_response,
                    d.xp_earned AS legacy_xp_earned,
                    COALESCE(a.xp_amount, 0)::int AS verified_xp_earned, d.updated_at
             FROM dataquest.dq_day_progress d
             LEFT JOIN dataquest.dq_xp_awards a
               ON a.learner_id = d.learner_id AND a.day_number = d.day_number
              AND a.organization_id = d.organization_id AND a.learner_membership_id = d.learner_membership_id
             WHERE d.learner_id = $1 AND d.organization_id = $2 AND d.learner_membership_id = $3
             ORDER BY d.day_number`
          : `SELECT d.day_number AS day, d.status, d.task_response,
                    d.xp_earned AS legacy_xp_earned,
                    COALESCE(a.xp_amount, 0)::int AS verified_xp_earned, d.updated_at
             FROM dataquest.dq_day_progress d
             LEFT JOIN dataquest.dq_xp_awards a
               ON a.learner_id = d.learner_id AND a.day_number = d.day_number
              AND a.organization_id IS NULL AND a.learner_membership_id IS NULL
             WHERE d.learner_id = $1 AND d.organization_id IS NULL AND d.learner_membership_id IS NULL
             ORDER BY d.day_number`,
        tenant ? [scope.learnerId, scope.organizationId, scope.membershipId] : [scope.learnerId],
      );
      const xpTotal = await client.query(
        tenant
          ? `SELECT COALESCE(SUM(xp_amount), 0)::int AS total FROM dataquest.dq_xp_awards
             WHERE learner_id = $1 AND organization_id = $2 AND learner_membership_id = $3`
          : `SELECT COALESCE(SUM(xp_amount), 0)::int AS total FROM dataquest.dq_xp_awards
             WHERE learner_id = $1 AND organization_id IS NULL AND learner_membership_id IS NULL`,
        tenant ? [scope.learnerId, scope.organizationId, scope.membershipId] : [scope.learnerId],
      );
      await client.query("COMMIT");
      return NextResponse.json({ progress: progress.rows, verifiedXpTotal: xpTotal.rows[0].total }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Progress read failed", error);
    return NextResponse.json({ error: "Could not load progress." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
    const context = await currentOrganizationContext();

    const parsedBody = await readBoundedJson(request);
    if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    const body = parsedBody.value;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "A valid progress request is required." }, { status: 400 });
    }
    const fields = body as Record<string, unknown>;
    const unexpectedFields = Object.keys(fields).filter((field) => !["day", "taskResponse"].includes(field));
    if (unexpectedFields.length > 0) return NextResponse.json({ error: "Only day and taskResponse may be submitted." }, { status: 400 });

    const day = fields.day;
    if (typeof day !== "number" || !Number.isInteger(day) || !courseDays.some((courseDay) => courseDay.day === day)) {
      return NextResponse.json({ error: "A valid course day is required." }, { status: 400 });
    }
    const taskResponse = fields.taskResponse === undefined ? "" : fields.taskResponse;
    if (typeof taskResponse !== "string") return NextResponse.json({ error: "taskResponse must be a string." }, { status: 400 });
    if (taskResponse.length > MAX_TASK_RESPONSE_LENGTH) {
      return NextResponse.json({ error: `taskResponse must be ${MAX_TASK_RESPONSE_LENGTH} characters or fewer.` }, { status: 400 });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveProgressScope(client, request, user, context);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Student membership is unavailable." }, { status: 403 });
      }
      const tenant = scope.kind === "tenant";
      const result = await client.query(
        tenant
          ? `WITH saved_progress AS (
               INSERT INTO dataquest.dq_day_progress AS saved
                 (learner_id, organization_id, learner_membership_id, day_number, status, task_response, xp_earned)
               VALUES ($1, $2, $3, $4, 'in_progress', $5, 0)
               ON CONFLICT (organization_id, learner_membership_id, day_number) WHERE organization_id IS NOT NULL DO UPDATE SET
                 status = CASE WHEN saved.status = 'completed' THEN saved.status ELSE 'in_progress' END,
                 task_response = EXCLUDED.task_response, updated_at = now()
               RETURNING learner_id, organization_id, learner_membership_id, day_number AS day,
                         status, task_response, xp_earned AS legacy_xp_earned, updated_at
             )
             SELECT p.day, p.status, p.task_response, p.legacy_xp_earned, p.updated_at,
                    COALESCE(a.xp_amount, 0)::int AS verified_xp_earned
             FROM saved_progress p
             LEFT JOIN dataquest.dq_xp_awards a
               ON a.learner_id = p.learner_id AND a.day_number = p.day
              AND a.organization_id = p.organization_id AND a.learner_membership_id = p.learner_membership_id`
          : `WITH saved_progress AS (
               INSERT INTO dataquest.dq_day_progress AS saved
                 (learner_id, day_number, status, task_response, xp_earned)
               VALUES ($1, $2, 'in_progress', $3, 0)
               ON CONFLICT (learner_id, day_number) WHERE organization_id IS NULL DO UPDATE SET
                 status = CASE WHEN saved.status = 'completed' THEN saved.status ELSE 'in_progress' END,
                 task_response = EXCLUDED.task_response, updated_at = now()
               RETURNING learner_id, day_number AS day, status, task_response,
                         xp_earned AS legacy_xp_earned, updated_at
             )
             SELECT p.day, p.status, p.task_response, p.legacy_xp_earned, p.updated_at,
                    COALESCE(a.xp_amount, 0)::int AS verified_xp_earned
             FROM saved_progress p
             LEFT JOIN dataquest.dq_xp_awards a
               ON a.learner_id = p.learner_id AND a.day_number = p.day
              AND a.organization_id IS NULL AND a.learner_membership_id IS NULL`,
        tenant ? [scope.learnerId, scope.organizationId, scope.membershipId, day, taskResponse] : [scope.learnerId, day, taskResponse],
      );
      await client.query("COMMIT");
      return NextResponse.json({ progress: result.rows[0] }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Progress save failed", error);
    return NextResponse.json({ error: "Could not save progress." }, { status: 503 });
  }
}
