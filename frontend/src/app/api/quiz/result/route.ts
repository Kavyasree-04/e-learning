import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { resolveQuizScope } from "@/lib/quiz-scope";
import courseData from "@/data/course.json";
import { LAST_RELEASED_QUIZ_DAY } from "@/lib/quiz-access";

export const runtime = "nodejs";
const courseDays = courseData as { day: number }[];

export async function GET(request: NextRequest) {
  const user = await currentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const rawDay = request.nextUrl.searchParams.get("day");
  const day = rawDay === null ? NaN : Number(rawDay);
  if (!Number.isInteger(day) || !courseDays.some((courseDay) => courseDay.day === day)) return NextResponse.json({ error: "Invalid course day." }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
  if (day > LAST_RELEASED_QUIZ_DAY) return NextResponse.json({ error: "This course day is not in the current release." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const scope = await resolveQuizScope(client, user);
    if (!scope) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Student sign-in required." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    }
    const values = scope.kind === "tenant" ? [scope.learnerId, day, scope.organizationId, scope.membershipId] : [scope.learnerId, day];
    const tenantFilter = scope.kind === "tenant"
      ? "organization_id = $3 AND learner_membership_id = $4"
      : "organization_id IS NULL AND learner_membership_id IS NULL";
    const active = await client.query(
      `SELECT id FROM dataquest.dq_quiz_attempts WHERE learner_id = $1 AND day_number = $2
        AND ${tenantFilter} AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1`, values);
    if (active.rows[0]) {
      await client.query("COMMIT");
      return NextResponse.json({ status: "in_progress" }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    }
    const result = await client.query(
      `SELECT id, day_number AS day, score, total_questions AS total, submitted_at
         FROM dataquest.dq_quiz_attempts WHERE learner_id = $1 AND day_number = $2
          AND ${tenantFilter} AND status = 'submitted'
        ORDER BY submitted_at DESC LIMIT 1`, values);
    if (!result.rows[0]) {
      await client.query("COMMIT");
      return NextResponse.json({ error: "Quiz result not found." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
    }
    const row = result.rows[0];
    await client.query("COMMIT");
    return NextResponse.json({ attemptId: row.id, day: row.day, score: row.score, total: row.total, percentage: Math.round((row.score / row.total) * 100), submittedAt: row.submitted_at }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "Could not load quiz result." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  } finally {
    client.release();
  }
}
