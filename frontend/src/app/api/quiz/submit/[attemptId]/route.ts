import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { resolveQuizScope } from "@/lib/quiz-scope";
import { isTrustedOrigin } from "@/lib/csrf";
import { readQuizJson } from "@/lib/quiz-request";
import { LAST_RELEASED_QUIZ_DAY } from "@/lib/quiz-access";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: { params: Promise<{ attemptId: string }> }) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
    const { attemptId } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attemptId)) return NextResponse.json({ error: "Invalid quiz attempt." }, { status: 400 });
    const parsed = await readQuizJson(request);
    if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Quiz request is too large." : "Invalid quiz submission." }, { status: parsed.status });
    if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return NextResponse.json({ error: "Invalid quiz submission." }, { status: 400 });
    const fields = parsed.value as Record<string, unknown>;
    if (Object.keys(fields).length !== 1 || !Array.isArray(fields.answers) || fields.answers.length < 1 || fields.answers.length > 50) return NextResponse.json({ error: "Invalid quiz submission." }, { status: 400 });
    const submitted = new Map<string, number>();
    for (const item of fields.answers) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return NextResponse.json({ error: "Invalid quiz answers." }, { status: 400 });
      const answer = item as Record<string, unknown>;
      if (Object.keys(answer).length !== 2 || typeof answer.questionId !== "string" || !/^day-(\d+)-q-(\d+)$/.test(answer.questionId) || typeof answer.optionIndex !== "number" || !Number.isInteger(answer.optionIndex) || answer.optionIndex < 0 || answer.optionIndex > 3 || submitted.has(answer.questionId)) {
        return NextResponse.json({ error: "Invalid quiz answers." }, { status: 400 });
      }
      submitted.set(answer.questionId, answer.optionIndex);
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveQuizScope(client, user);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Quiz attempt not found." }, { status: 404 });
      }
      const scopeSql = scope.kind === "tenant"
        ? "AND organization_id = $3 AND learner_membership_id = $4"
        : "AND organization_id IS NULL AND learner_membership_id IS NULL";
      const attemptResult = await client.query(
        `SELECT id, day_number, total_questions, status FROM dataquest.dq_quiz_attempts
         WHERE id = $1 AND learner_id = $2 ${scope.kind === "tenant" ? "AND organization_id = $3 AND learner_membership_id = $4" : "AND organization_id IS NULL AND learner_membership_id IS NULL"} FOR UPDATE`,
        scope.kind === "tenant" ? [attemptId, scope.learnerId, scope.organizationId, scope.membershipId] : [attemptId, scope.learnerId]
      );
      const attempt = attemptResult.rows[0];
      if (!attempt) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Quiz attempt not found." }, { status: 404 });
      }
      if (attempt.day_number > LAST_RELEASED_QUIZ_DAY) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "This course day is not in the current release." }, { status: 403 });
      }
      if (attempt.status !== "in_progress") {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Quiz attempt was already submitted." }, { status: 409 });
      }
      const stored = await client.query(
        `SELECT question_id, correct_option_index FROM dataquest.dq_quiz_attempt_questions
         WHERE attempt_id = $1 ${scopeSql.replaceAll("$3", "$2").replaceAll("$4", "$3")} ORDER BY question_id`,
        scope.kind === "tenant" ? [attemptId, scope.organizationId, scope.membershipId] : [attemptId]
      );
      if (stored.rows.length !== attempt.total_questions || submitted.size !== stored.rows.length || stored.rows.some((row) => !submitted.has(row.question_id))) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Submitted questions do not match this quiz." }, { status: 400 });
      }
      let score = 0;
      for (const row of stored.rows) {
        const optionIndex = submitted.get(row.question_id)!;
        if (optionIndex >= 4) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "Invalid answer option." }, { status: 400 });
        }
        if (optionIndex === row.correct_option_index) score++;
        await client.query(
          `UPDATE dataquest.dq_quiz_attempt_questions SET submitted_option_index = $3
           WHERE attempt_id = $1 AND question_id = $2 ${scope.kind === "tenant" ? "AND organization_id = $4 AND learner_membership_id = $5" : "AND organization_id IS NULL AND learner_membership_id IS NULL"}`,
          scope.kind === "tenant" ? [attemptId, row.question_id, optionIndex, scope.organizationId, scope.membershipId] : [attemptId, row.question_id, optionIndex]
        );
      }
      await client.query(
        `UPDATE dataquest.dq_quiz_attempts SET status = 'submitted', score = $2, submitted_at = now()
         WHERE id = $1 AND learner_id = $3 ${scope.kind === "tenant" ? "AND organization_id = $4 AND learner_membership_id = $5" : "AND organization_id IS NULL AND learner_membership_id IS NULL"}`,
        scope.kind === "tenant" ? [attemptId, score, scope.learnerId, scope.organizationId, scope.membershipId] : [attemptId, score, scope.learnerId]
      );
      await client.query("COMMIT");
      return NextResponse.json({ score, total: stored.rows.length, percentage: Math.round((score / stored.rows.length) * 100) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch {
    return NextResponse.json({ error: "Could not submit quiz." }, { status: 503 });
  }
}
