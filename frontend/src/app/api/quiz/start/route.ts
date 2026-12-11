import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { resolveQuizScope } from "@/lib/quiz-scope";
import { isTrustedOrigin } from "@/lib/csrf";
import { readQuizJson } from "@/lib/quiz-request";
import { questionsForDay } from "@/lib/quiz-bank";
import { randomizeOptions } from "@/lib/quiz-bank";
import { checkRateLimits } from "@/lib/rate-limit";
import { LAST_RELEASED_QUIZ_DAY } from "@/lib/quiz-access";
import courseData from "@/data/course.json";

export const runtime = "nodejs";
const courseDays = courseData as { day: number }[];
const MAX_ATTEMPTS_PER_DAY = 3; // One initial attempt plus two retakes.

function publicQuestions(day: number, rows: { question_id: string; option_order: number[] }[]) {
  const bank = new Map(questionsForDay(day).map((question) => [question.id, question]));
  return rows.map((row) => {
    const question = bank.get(row.question_id);
    if (!question || !Array.isArray(row.option_order) || row.option_order.length !== question.o.length) throw new Error("Stored quiz attempt is invalid");
    return { id: question.id, question: question.q, options: row.option_order.map((index) => question.o[index]) };
  });
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
    const rateLimit = await checkRateLimits(request, [
      { name: "quiz-start-ip", requests: 40, window: "1 h" },
      { name: "quiz-start-learner", requests: 10, window: "1 h", identityOnly: true, identityParts: [user.id] },
    ]);
    if (rateLimit.status === "rate_limited") return NextResponse.json({ error: "Too many quiz starts. Try again later." }, { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } });
    if (rateLimit.status === "unavailable") return NextResponse.json({ error: "Quiz service is temporarily unavailable." }, { status: 503 });
    const parsed = await readQuizJson(request);
    if (!parsed.ok) return NextResponse.json({ error: parsed.status === 413 ? "Quiz request is too large." : "Invalid quiz request." }, { status: parsed.status });
    if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return NextResponse.json({ error: "Invalid quiz request." }, { status: 400 });
    const fields = parsed.value as Record<string, unknown>;
    if (Object.keys(fields).length !== 1 || Object.keys(fields)[0] !== "day" || typeof fields.day !== "number" || !Number.isInteger(fields.day) || !courseDays.some(({ day }) => day === fields.day)) {
      return NextResponse.json({ error: "Invalid course day." }, { status: 400 });
    }
    if ((fields.day as number) > LAST_RELEASED_QUIZ_DAY) return NextResponse.json({ error: "This course day is not in the current release." }, { status: 403 });
    const questions = questionsForDay(fields.day as number);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const scope = await resolveQuizScope(client, user, "update");
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Student sign-in required." }, { status: 403 });
      }
      const tenantValues = scope.kind === "tenant" ? [scope.organizationId, scope.membershipId] : [];
      const attemptFilter = scope.kind === "legacy"
        ? "learner_id = $1 AND organization_id IS NULL AND learner_membership_id IS NULL"
        : "learner_id = $1 AND organization_id = $3 AND learner_membership_id = $4";
      const activeParams = scope.kind === "tenant" ? [scope.learnerId, fields.day, ...tenantValues] : [scope.learnerId, fields.day];
      const active = await client.query(
        `SELECT id FROM dataquest.dq_quiz_attempts
         WHERE ${attemptFilter} AND day_number = $2 AND status = 'in_progress'
         ORDER BY started_at DESC LIMIT 1 FOR UPDATE`,
        activeParams
      );
      let attemptId: string;
      if (active.rows[0]) {
        attemptId = active.rows[0].id as string;
      } else {
        const count = await client.query(
          `SELECT count(*)::int AS total FROM dataquest.dq_quiz_attempts
           WHERE ${attemptFilter} AND day_number = $2 AND status = 'submitted'`,
          activeParams
        );
        if (count.rows[0].total >= MAX_ATTEMPTS_PER_DAY) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "You have used the three attempts available for this day." }, { status: 429 });
        }
        const attempt = await client.query(
          scope.kind === "tenant"
            ? `INSERT INTO dataquest.dq_quiz_attempts (learner_id, day_number, total_questions, organization_id, learner_membership_id)
               VALUES ($1, $2, $3, $4, $5) RETURNING id`
            : `INSERT INTO dataquest.dq_quiz_attempts (learner_id, day_number, total_questions)
               VALUES ($1, $2, $3) RETURNING id`,
          scope.kind === "tenant"
            ? [scope.learnerId, fields.day, questions.length, scope.organizationId, scope.membershipId]
            : [scope.learnerId, fields.day, questions.length]
        );
        attemptId = attempt.rows[0].id as string;
        for (const question of questions) {
          const randomized = randomizeOptions(question);
          await client.query(
            scope.kind === "tenant"
              ? `INSERT INTO dataquest.dq_quiz_attempt_questions (attempt_id, question_id, correct_option_index, option_order, organization_id, learner_membership_id)
                 VALUES ($1, $2, $3, $4, $5, $6)`
              : `INSERT INTO dataquest.dq_quiz_attempt_questions (attempt_id, question_id, correct_option_index, option_order)
                 VALUES ($1, $2, $3, $4)`,
            scope.kind === "tenant"
              ? [attemptId, question.id, randomized.correctOptionIndex, randomized.optionOrder, scope.organizationId, scope.membershipId]
              : [attemptId, question.id, randomized.correctOptionIndex, randomized.optionOrder]
          );
        }
      }
      const attemptQuestions = await client.query(
        `SELECT question_id, option_order FROM dataquest.dq_quiz_attempt_questions
         WHERE attempt_id = $1 ${scope.kind === "tenant" ? "AND organization_id = $2 AND learner_membership_id = $3" : "AND organization_id IS NULL AND learner_membership_id IS NULL"}
         ORDER BY split_part(question_id, '-q-', 2)::integer`,
        scope.kind === "tenant" ? [attemptId, scope.organizationId, scope.membershipId] : [attemptId]
      );
      const responseQuestions = publicQuestions(fields.day as number, attemptQuestions.rows);
      await client.query("COMMIT");
      return NextResponse.json({ attemptId, day: fields.day, questions: responseQuestions }, { status: active.rows[0] ? 200 : 201, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch {
    return NextResponse.json({ error: "Could not start quiz." }, { status: 503 });
  }
}
