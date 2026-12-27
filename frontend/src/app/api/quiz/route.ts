import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import {
  QUESTIONS_PER_STUDENT,
  getCourseDay,
  getQuizBankForDay,
  maxQuizXpForDay,
  selectStudentQuizQuestions,
} from "@/lib/curriculum";
import {
  MIN_PRACTICAL_TASK_LENGTH,
  getStudentMaxUnlockedDay,
} from "@/lib/progress";

export const runtime = "nodejs";

type StoredAttemptRow = {
  id: string;
  attempt_number: number;
  question_ids: string[];
  answers: Record<string, number>;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  xp_awarded: number;
  submitted_at: string;
};

function sanitizeQuestions(
  questions: ReturnType<typeof selectStudentQuizQuestions>
) {
  return questions.map(({ id, q, o }) => ({ id, q, o }));
}

function gradeSubmission(
  assignedQuestions: ReturnType<typeof selectStudentQuizQuestions>,
  answers: Record<string, number>,
  maxQuizXp: number
) {
  let score = 0;
  const results = assignedQuestions.map((question) => {
    const rawPick = answers[question.id];
    const selectedIndex =
      typeof rawPick === "number" && Number.isInteger(rawPick) ? rawPick : -1;
    const isCorrect = selectedIndex === question.a;
    if (isCorrect) score += 1;
    return {
      id: question.id,
      q: question.q,
      o: question.o,
      selectedIndex,
      correctIndex: question.a,
      isCorrect,
      explanation: question.e,
    };
  });

  const total = assignedQuestions.length;
  const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
  const passed = score >= Math.ceil(total * 0.6); // 3/5 = 60%+
  const xpAwarded = total > 0 ? Math.round((score / total) * maxQuizXp) : 0;

  return { score, total, percentage, passed, xpAwarded, results };
}

export async function GET(req: NextRequest) {
  const user = await currentUser("student");
  if (user?.role !== "student") {
    return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
  }

  const day = Number(req.nextUrl.searchParams.get("day"));
  const retake = req.nextUrl.searchParams.get("retake") === "1";
  const courseDay = getCourseDay(day);
  if (!courseDay) {
    return NextResponse.json({ error: "Valid day (1-90) is required." }, { status: 400 });
  }

  const bank = getQuizBankForDay(day);
  if (bank.length === 0) {
    return NextResponse.json({ error: "Quiz bank not found for this day." }, { status: 404 });
  }

  try {
    const maxUnlockedDay = await getStudentMaxUnlockedDay(user.id);
    if (day > maxUnlockedDay) {
      return NextResponse.json(
        {
          error: `Day ${day} is locked. Complete Day ${maxUnlockedDay} first.`,
          maxUnlockedDay,
        },
        { status: 403 }
      );
    }

    const attemptRes = await pool.query<StoredAttemptRow>(
      `SELECT id, attempt_number, question_ids, answers, score, total, percentage, passed, xp_awarded, submitted_at
       FROM dataquest.dq_quiz_attempts
       WHERE learner_id = $1 AND day_number = $2
       ORDER BY attempt_number DESC, submitted_at DESC
       LIMIT 1`,
      [user.id, day]
    );

    const latest = attemptRes.rows[0] ?? null;

    if (latest && !retake) {
      const byId = new Map(bank.map((item) => [item.id, item]));
      const assigned = (latest.question_ids || [])
        .map((id) => byId.get(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const graded = gradeSubmission(
        assigned.length > 0
          ? assigned
          : selectStudentQuizQuestions(user.id, day, Math.max(0, latest.attempt_number - 1)),
        latest.answers || {},
        maxQuizXpForDay(courseDay)
      );

      return NextResponse.json({
        day,
        bankSize: bank.length,
        questionCount: QUESTIONS_PER_STUDENT,
        attemptOffset: Math.max(0, latest.attempt_number - 1),
        attemptNumber: latest.attempt_number,
        questions: sanitizeQuestions(assigned.length > 0 ? assigned : selectStudentQuizQuestions(user.id, day, 0)),
        submission: {
          score: latest.score,
          total: latest.total,
          percentage: latest.percentage,
          passed: latest.passed,
          xpAwarded: latest.xp_awarded,
          submittedAt: latest.submitted_at,
          results: graded.results,
        },
      });
    }

    const attemptOffset = latest ? latest.attempt_number : 0;
    const assigned = selectStudentQuizQuestions(user.id, day, attemptOffset);

    return NextResponse.json({
      day,
      bankSize: bank.length,
      questionCount: assigned.length,
      attemptOffset,
      attemptNumber: attemptOffset + 1,
      questions: sanitizeQuestions(assigned),
      submission: null,
    });
  } catch (error) {
    console.error("Quiz load failed", error);
    return NextResponse.json(
      { error: "Could not load quiz right now." },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  const user = await currentUser("student");
  if (user?.role !== "student") {
    return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
  }

  const body = await req.json();
  const day = Number(body.day);
  const courseDay = getCourseDay(day);
  if (!courseDay) {
    return NextResponse.json({ error: "Valid day (1-90) is required." }, { status: 400 });
  }

  const answersInput =
    body.answers && typeof body.answers === "object" && !Array.isArray(body.answers)
      ? (body.answers as Record<string, unknown>)
      : null;

  if (!answersInput) {
    return NextResponse.json({ error: "Quiz answers are required." }, { status: 400 });
  }

  const attemptOffset = Math.max(0, Math.min(1000, Number(body.attemptOffset ?? 0) || 0));
  const assigned = selectStudentQuizQuestions(user.id, day, attemptOffset);
  if (assigned.length === 0) {
    return NextResponse.json({ error: "Quiz bank not found for this day." }, { status: 404 });
  }

  const sanitizedAnswers: Record<string, number> = {};
  for (const q of assigned) {
    const val = Number(answersInput[q.id]);
    if (!Number.isInteger(val) || val < 0 || val >= q.o.length) {
      return NextResponse.json(
        { error: "Please answer all 5 questions before submitting." },
        { status: 400 }
      );
    }
    sanitizedAnswers[q.id] = val;
  }

  const maxQuizXp = maxQuizXpForDay(courseDay);
  const graded = gradeSubmission(assigned, sanitizedAnswers, maxQuizXp);
  const questionIds = assigned.map((q) => q.id);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const maxUnlockedDay = await getStudentMaxUnlockedDay(user.id);
    if (day > maxUnlockedDay) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error: `Day ${day} is locked. Complete Day ${maxUnlockedDay} first.`,
          maxUnlockedDay,
        },
        { status: 403 }
      );
    }

    const existingRes = await client.query<{
      status: string;
      task_response: string;
      practice_xp_earned: number;
    }>(
      `SELECT status, task_response, practice_xp_earned
       FROM dataquest.dq_day_progress
       WHERE learner_id = $1 AND day_number = $2
       FOR UPDATE`,
      [user.id, day]
    );
    const existing = existingRes.rows[0];
    const hasPracticalTask =
      courseDay.kind === "boss" ||
      (existing?.task_response?.trim().length ?? 0) >= MIN_PRACTICAL_TASK_LENGTH ||
      (existing?.practice_xp_earned ?? 0) > 0;

    const countRes = await client.query<{ next_num: number }>(
      `SELECT COALESCE(MAX(attempt_number), 0)::int + 1 AS next_num
       FROM dataquest.dq_quiz_attempts
       WHERE learner_id = $1 AND day_number = $2`,
      [user.id, day]
    );
    const attemptNumber = countRes.rows[0]?.next_num ?? 1;

    const inserted = await client.query<{ submitted_at: string }>(
      `INSERT INTO dataquest.dq_quiz_attempts
        (learner_id, day_number, attempt_number, question_ids, answers, score, total, percentage, passed, xp_awarded)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10)
       RETURNING submitted_at`,
      [
        user.id,
        day,
        attemptNumber,
        JSON.stringify(questionIds),
        JSON.stringify(sanitizedAnswers),
        graded.score,
        graded.total,
        graded.percentage,
        graded.passed,
        graded.xpAwarded,
      ]
    );

    const newStatus =
      existing?.status === "completed" || (graded.passed && hasPracticalTask)
        ? "completed"
        : "in_progress";

    const progressRes = await client.query(
      `INSERT INTO dataquest.dq_day_progress
        (learner_id, day_number, status, quiz_xp_earned, quiz_completed, xp_earned)
       VALUES ($1, $2, $3, $4, $5, $4)
       ON CONFLICT (learner_id, day_number) DO UPDATE SET
         status = CASE
           WHEN dataquest.dq_day_progress.status = 'completed' OR EXCLUDED.status = 'completed' THEN 'completed'
           ELSE dataquest.dq_day_progress.status
         END,
         quiz_completed = dataquest.dq_day_progress.quiz_completed OR EXCLUDED.quiz_completed,
         quiz_xp_earned = GREATEST(dataquest.dq_day_progress.quiz_xp_earned, EXCLUDED.quiz_xp_earned),
         xp_earned = GREATEST(
           dataquest.dq_day_progress.xp_earned,
           dataquest.dq_day_progress.practice_xp_earned + GREATEST(dataquest.dq_day_progress.quiz_xp_earned, EXCLUDED.quiz_xp_earned)
         ),
         updated_at = now()
       RETURNING day_number AS day, status, task_response, xp_earned, practice_xp_earned, quiz_xp_earned, quiz_completed, updated_at`,
      [user.id, day, newStatus, graded.xpAwarded, graded.passed]
    );

    await client.query(
      `UPDATE dataquest.dq_learners SET last_active_at = now() WHERE id = $1`,
      [user.id]
    );
    await client.query("COMMIT");

    const updatedMaxUnlocked = await getStudentMaxUnlockedDay(user.id);

    return NextResponse.json({
      day,
      attemptNumber,
      submission: {
        score: graded.score,
        total: graded.total,
        percentage: graded.percentage,
        passed: graded.passed,
        xpAwarded: graded.xpAwarded,
        submittedAt: inserted.rows[0]?.submitted_at,
        results: graded.results,
      },
      progress: progressRes.rows[0],
      maxUnlockedDay: updatedMaxUnlocked,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Quiz grading save failed", error);
    return NextResponse.json(
      { error: "Could not save quiz score right now." },
      { status: 503 }
    );
  } finally {
    client.release();
  }
}
