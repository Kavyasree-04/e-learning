import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { getCourseDay, maxPracticeXpForDay } from "@/lib/curriculum";
import {
  MIN_PRACTICAL_TASK_LENGTH,
  computeMaxUnlockedDay,
  getStudentMaxUnlockedDay,
} from "@/lib/progress";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser("student");
  if (user?.role !== "student") {
    return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
  }
  try {
    const [progressRes, quizRes, notesRes, activityRes] = await Promise.all([
      pool.query(
        `SELECT d.day_number AS day, d.status, d.task_response, d.xp_earned,
                d.practice_xp_earned, d.quiz_xp_earned, d.quiz_completed, d.updated_at,
                d.review_status, d.mentor_feedback, d.reviewed_by, d.reviewed_at
         FROM dataquest.dq_day_progress d
         WHERE d.learner_id = $1
         ORDER BY d.day_number`,
        [user.id]
      ),
      pool.query(
        `SELECT DISTINCT ON (day_number)
                day_number AS day, attempt_number, score, total, percentage, passed, xp_awarded, submitted_at
         FROM dataquest.dq_quiz_attempts
         WHERE learner_id = $1
         ORDER BY day_number, attempt_number DESC, submitted_at DESC`,
        [user.id]
      ),
      pool.query(
        `SELECT id, mentor_email, note, created_at
         FROM dataquest.dq_mentor_notes
         WHERE learner_id = $1
         ORDER BY created_at DESC
         LIMIT 20`,
        [user.id]
      ),
      pool.query<{ ts: string }>(
        `SELECT updated_at AS ts FROM dataquest.dq_day_progress WHERE learner_id = $1
         UNION ALL
         SELECT submitted_at AS ts FROM dataquest.dq_quiz_attempts WHERE learner_id = $1`,
        [user.id]
      ),
    ]);

    const maxUnlockedDay = computeMaxUnlockedDay(progressRes.rows);

    return NextResponse.json({
      progress: progressRes.rows,
      quizAttempts: quizRes.rows,
      mentorNotes: notesRes.rows,
      activityTimestamps: activityRes.rows.map((r) => r.ts),
      maxUnlockedDay,
    });
  } catch (error) {
    console.error("Progress read failed", error);
    return NextResponse.json(
      { error: "Database unavailable. Run db/schema.sql and check DATABASE_URL." },
      { status: 503 }
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await currentUser("student");
  if (user?.role !== "student") {
    return NextResponse.json({ error: "Student sign-in required." }, { status: 401 });
  }
  const body = await request.json();
  const day = Number(body.day);
  const courseDay = getCourseDay(day);
  if (!courseDay) {
    return NextResponse.json({ error: "Valid day (1-90) is required." }, { status: 400 });
  }

  const taskResponse = String(body.taskResponse ?? "").trim().slice(0, 12000);
  if (courseDay.kind !== "boss" && taskResponse.length < MIN_PRACTICAL_TASK_LENGTH) {
    return NextResponse.json(
      {
        error: `Please enter your practical task response (at least ${MIN_PRACTICAL_TASK_LENGTH} characters) before submitting.`,
      },
      { status: 400 }
    );
  }

  const maxPracticeXp = maxPracticeXpForDay(courseDay);
  const requestedXp = Number.isFinite(Number(body.xp))
    ? Math.max(0, Math.min(maxPracticeXp, Number(body.xp)))
    : maxPracticeXp;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const maxUnlockedDay = await getStudentMaxUnlockedDay(user.id);
    if (day > maxUnlockedDay) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error: `Day ${day} is locked. Complete Day ${maxUnlockedDay} (practical task and quiz) first.`,
          maxUnlockedDay,
        },
        { status: 403 }
      );
    }

    const existingRes = await client.query<{
      status: string;
      quiz_completed: boolean;
    }>(
      `SELECT status, quiz_completed
       FROM dataquest.dq_day_progress
       WHERE learner_id = $1 AND day_number = $2
       FOR UPDATE`,
      [user.id, day]
    );
    const existing = existingRes.rows[0];
    const quizDone = Boolean(existing?.quiz_completed);
    // A session is only fully completed once BOTH practical task is submitted AND quiz is passed (or already completed).
    const nextStatus =
      existing?.status === "completed" || quizDone ? "completed" : "in_progress";

    const progress = await client.query(
      `INSERT INTO dataquest.dq_day_progress(learner_id, day_number, status, task_response, practice_xp_earned, xp_earned)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (learner_id, day_number) DO UPDATE SET
         status = CASE
           WHEN dataquest.dq_day_progress.status = 'completed' OR dataquest.dq_day_progress.quiz_completed = true THEN 'completed'
           ELSE 'in_progress'
         END,
         review_status = CASE
           WHEN dataquest.dq_day_progress.task_response IS DISTINCT FROM EXCLUDED.task_response THEN 'pending'
           ELSE dataquest.dq_day_progress.review_status
         END,
         task_response = EXCLUDED.task_response,
         practice_xp_earned = GREATEST(dataquest.dq_day_progress.practice_xp_earned, EXCLUDED.practice_xp_earned),
         xp_earned = GREATEST(
           dataquest.dq_day_progress.xp_earned,
           GREATEST(dataquest.dq_day_progress.practice_xp_earned, EXCLUDED.practice_xp_earned) + dataquest.dq_day_progress.quiz_xp_earned
         ),
         updated_at = now()
       RETURNING day_number AS day, status, task_response, xp_earned, practice_xp_earned, quiz_xp_earned, quiz_completed, updated_at, review_status, mentor_feedback, reviewed_by, reviewed_at`,
      [user.id, day, nextStatus, taskResponse, requestedXp]
    );

    await client.query(
      "UPDATE dataquest.dq_learners SET last_active_at = now() WHERE id = $1",
      [user.id]
    );
    await client.query("COMMIT");

    const updatedMaxUnlocked = await getStudentMaxUnlockedDay(user.id);
    return NextResponse.json({
      progress: progress.rows[0],
      maxUnlockedDay: updatedMaxUnlocked,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Progress save failed", error);
    return NextResponse.json({ error: "Could not save progress." }, { status: 503 });
  } finally {
    client.release();
  }
}
