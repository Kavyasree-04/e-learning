import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { resolveOptionalRoleUser } from "@/lib/auth";
import { getAllLessonsSummary } from "@/lib/curriculum";
import { pool } from "@/lib/db";
import {
  parseReportRange,
  summarizeCompletion,
  summarizeProjects,
  summarizeQuiz,
} from "@/lib/reporting";

export const runtime = "nodejs";

type MentorReportRow = {
  learner_id: string;
  full_name: string;
  email: string;
  last_active_at: Date | string | null;
  completed: number;
  saved_period: number;
  last_saved: Date | string | null;
  xp_total: number;
  xp_period: number;
  quiz_submitted: number;
  quiz_score: number;
  quiz_questions: number;
  project_submitted: number;
  project_approved: number;
  version_period: number;
  review_period: number;
  review_approved: number;
};

export async function GET(request: NextRequest) {
  try {
    const auth = await resolveOptionalRoleUser(
      request.nextUrl.searchParams.getAll("role")
    );
    if (auth.status === "invalid_role") {
      return NextResponse.json(
        { error: "A valid role is required." },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    if (auth.status === "ambiguous") {
      return NextResponse.json(
        {
          error:
            "Both student and mentor sessions are active. Select Student or Mentor to continue.",
        },
        { status: 409, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    if (auth.status !== "ok") {
      return NextResponse.json(
        { error: "Sign-in required." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    const user = auth.user;

    const rangeParams = new URLSearchParams(request.nextUrl.searchParams);
    rangeParams.delete("role");
    const parsed = parseReportRange(rangeParams);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: parsed.error },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (user.role !== "student" && user.role !== "mentor") {
      return NextResponse.json(
        { error: "Sign-in required." },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const projectDays = getAllLessonsSummary()
      .filter((d) => d.kind === "project")
      .map((d) => d.day);

    const client = await pool.connect();
    try {
      await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const report =
        user.role === "student"
          ? await getStudentReport(client, user.id, parsed.range, projectDays)
          : await getMentorReport(client, parsed.range, projectDays);
      await client.query("COMMIT");
      return NextResponse.json(
        { range: parsed.range, ...report },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json(
        { error: "Could not load reports." },
        { status: 503, headers: { "Cache-Control": "private, no-store" } }
      );
    } finally {
      client.release();
    }
  } catch {
    return NextResponse.json(
      { error: "Could not load reports." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}

async function getStudentReport(
  client: PoolClient,
  learnerId: string,
  range: { fromTimestamp: string; toExclusiveTimestamp: string },
  projectDays: number[]
) {
  const values = [learnerId, range.fromTimestamp, range.toExclusiveTimestamp];

  const [progress, quiz, attempts, statuses, projectEvents] = await Promise.all([
    client.query<{
      completed_days: number;
      saved_days_in_range: number;
      last_saved_at: string | null;
      xp_total: number;
      xp_in_range: number;
    }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_days,
              COUNT(*) FILTER (WHERE updated_at >= $2 AND updated_at < $3)::int AS saved_days_in_range,
              MAX(updated_at) AS last_saved_at,
              COALESCE(SUM(xp_earned), 0)::int AS xp_total,
              COALESCE(SUM(xp_earned) FILTER (WHERE updated_at >= $2 AND updated_at < $3), 0)::int AS xp_in_range
         FROM dataquest.dq_day_progress
        WHERE learner_id = $1`,
      values
    ),
    client.query<{
      submitted_attempts: number;
      score_total: number;
      question_total: number;
    }>(
      `SELECT COUNT(*) FILTER (WHERE submitted_at >= $2 AND submitted_at < $3)::int AS submitted_attempts,
              COALESCE(SUM(score) FILTER (WHERE submitted_at >= $2 AND submitted_at < $3), 0)::int AS score_total,
              COALESCE(SUM(total) FILTER (WHERE submitted_at >= $2 AND submitted_at < $3), 0)::int AS question_total
         FROM dataquest.dq_quiz_attempts
        WHERE learner_id = $1`,
      values
    ),
    client.query<{
      id: string;
      day: number;
      status: string;
      score: number;
      total: number;
      percentage: number;
      started_at: string;
      submitted_at: string;
    }>(
      `SELECT id,
              day_number AS day,
              'submitted' AS status,
              score,
              total,
              percentage,
              submitted_at AS started_at,
              submitted_at
         FROM dataquest.dq_quiz_attempts
        WHERE learner_id = $1
          AND submitted_at >= $2
          AND submitted_at < $3
        ORDER BY submitted_at DESC
        LIMIT 500`,
      values
    ),
    client.query<{ status: string; count: number }>(
      `SELECT CASE WHEN review_status = 'reviewed' THEN 'approved' ELSE 'submitted' END AS status,
              COUNT(*)::int AS count
         FROM dataquest.dq_day_progress
        WHERE learner_id = $1
          AND day_number = ANY($2::int[])
          AND length(trim(task_response)) > 0
        GROUP BY 1`,
      [learnerId, projectDays]
    ),
    client.query<{
      versions: number;
      reviews: number;
      approved: number;
    }>(
      `SELECT COUNT(*) FILTER (WHERE updated_at >= $2 AND updated_at < $3)::int AS versions,
              COUNT(*) FILTER (WHERE reviewed_at IS NOT NULL AND reviewed_at >= $2 AND reviewed_at < $3)::int AS reviews,
              COUNT(*) FILTER (WHERE review_status = 'reviewed' AND reviewed_at IS NOT NULL AND reviewed_at >= $2 AND reviewed_at < $3)::int AS approved
         FROM dataquest.dq_day_progress
        WHERE learner_id = $1
          AND day_number = ANY($4::int[])
          AND length(trim(task_response)) > 0`,
      [learnerId, range.fromTimestamp, range.toExclusiveTimestamp, projectDays]
    ),
  ]);

  const p = progress.rows[0];
  const q = quiz.rows[0];
  const pe = projectEvents.rows[0];

  return {
    role: "student" as const,
    progress: {
      ...summarizeCompletion(p.completed_days),
      savedDaysInRange: p.saved_days_in_range,
      lastSavedAt: p.last_saved_at,
      completionDateNote:
        "Completion dates are not stored. Completed-day totals are all-time; saved activity is not treated as completion.",
    },
    xp: {
      verifiedTotal: p.xp_total,
      verifiedInRange: p.xp_in_range,
      source: "dq_day_progress",
    },
    quiz: {
      ...summarizeQuiz({
        startedAttempts: q.submitted_attempts,
        submittedAttempts: q.submitted_attempts,
        inProgressAttempts: 0,
        abandonedAttempts: 0,
        scoreTotal: q.score_total,
        questionTotal: q.question_total,
      }),
      attempts: attempts.rows,
    },
    projects: summarizeProjects(statuses.rows, {
      versions: pe.versions,
      reviews: pe.reviews,
      approved: pe.approved,
      changesRequested: 0,
      rejected: 0,
    }),
  };
}

async function getMentorReport(
  client: PoolClient,
  range: { fromTimestamp: string; toExclusiveTimestamp: string },
  projectDays: number[]
) {
  const result = await client.query<MentorReportRow>(
    `WITH progress AS (
       SELECT p.learner_id,
              COUNT(*) FILTER (WHERE p.status = 'completed')::int AS completed,
              COUNT(*) FILTER (WHERE p.updated_at >= $1 AND p.updated_at < $2)::int AS saved_period,
              MAX(p.updated_at) AS last_saved,
              COALESCE(SUM(p.xp_earned), 0)::int AS xp_total,
              COALESCE(SUM(p.xp_earned) FILTER (WHERE p.updated_at >= $1 AND p.updated_at < $2), 0)::int AS xp_period,
              COUNT(*) FILTER (WHERE p.day_number = ANY($3::int[]) AND length(trim(p.task_response)) > 0 AND p.review_status <> 'reviewed')::int AS project_submitted,
              COUNT(*) FILTER (WHERE p.day_number = ANY($3::int[]) AND length(trim(p.task_response)) > 0 AND p.review_status = 'reviewed')::int AS project_approved,
              COUNT(*) FILTER (WHERE p.day_number = ANY($3::int[]) AND length(trim(p.task_response)) > 0 AND p.updated_at >= $1 AND p.updated_at < $2)::int AS version_period,
              COUNT(*) FILTER (WHERE p.day_number = ANY($3::int[]) AND length(trim(p.task_response)) > 0 AND p.reviewed_at IS NOT NULL AND p.reviewed_at >= $1 AND p.reviewed_at < $2)::int AS review_period,
              COUNT(*) FILTER (WHERE p.day_number = ANY($3::int[]) AND length(trim(p.task_response)) > 0 AND p.review_status = 'reviewed' AND p.reviewed_at IS NOT NULL AND p.reviewed_at >= $1 AND p.reviewed_at < $2)::int AS review_approved
         FROM dataquest.dq_day_progress p
        GROUP BY p.learner_id
     ),
     quiz AS (
       SELECT q.learner_id,
              COUNT(*) FILTER (WHERE q.submitted_at >= $1 AND q.submitted_at < $2)::int AS submitted,
              COALESCE(SUM(q.score) FILTER (WHERE q.submitted_at >= $1 AND q.submitted_at < $2), 0)::int AS score_total,
              COALESCE(SUM(q.total) FILTER (WHERE q.submitted_at >= $1 AND q.submitted_at < $2), 0)::int AS question_total
         FROM dataquest.dq_quiz_attempts q
        GROUP BY q.learner_id
     )
     SELECT l.id AS learner_id,
            l.full_name,
            l.email,
            COALESCE(p.last_saved, l.last_active_at) AS last_active_at,
            COALESCE(p.completed, 0)::int AS completed,
            COALESCE(p.saved_period, 0)::int AS saved_period,
            p.last_saved,
            COALESCE(p.xp_total, 0)::int AS xp_total,
            COALESCE(p.xp_period, 0)::int AS xp_period,
            COALESCE(q.submitted, 0)::int AS quiz_submitted,
            COALESCE(q.score_total, 0)::int AS quiz_score,
            COALESCE(q.question_total, 0)::int AS quiz_questions,
            COALESCE(p.project_submitted, 0)::int AS project_submitted,
            COALESCE(p.project_approved, 0)::int AS project_approved,
            COALESCE(p.version_period, 0)::int AS version_period,
            COALESCE(p.review_period, 0)::int AS review_period,
            COALESCE(p.review_approved, 0)::int AS review_approved
       FROM dataquest.dq_learners l
       LEFT JOIN progress p ON p.learner_id = l.id
       LEFT JOIN quiz q ON q.learner_id = l.id
      WHERE l.role = 'student'
        AND l.account_status = 'active'
      ORDER BY l.full_name, l.id`,
    [range.fromTimestamp, range.toExclusiveTimestamp, projectDays]
  );

  const learners = result.rows.map((row) => ({
    learnerId: row.learner_id,
    name: row.full_name,
    email: row.email,
    lastActiveAt: row.last_active_at,
    progress: {
      ...summarizeCompletion(row.completed),
      savedDaysInRange: row.saved_period,
      lastSavedAt: row.last_saved,
      completionDateNote:
        "Completion dates are not stored; saved activity is not treated as completion.",
    },
    xp: { verifiedTotal: row.xp_total, verifiedInRange: row.xp_period },
    quiz: summarizeQuiz({
      startedAttempts: row.quiz_submitted,
      submittedAttempts: row.quiz_submitted,
      inProgressAttempts: 0,
      abandonedAttempts: 0,
      scoreTotal: row.quiz_score,
      questionTotal: row.quiz_questions,
    }),
    projects: summarizeProjects(
      [
        { status: "submitted", count: row.project_submitted },
        { status: "approved", count: row.project_approved },
      ],
      {
        versions: row.version_period,
        reviews: row.review_period,
        approved: row.review_approved,
        changesRequested: 0,
        rejected: 0,
      }
    ),
    _quizScore: Number(row.quiz_score),
    _quizQuestions: Number(row.quiz_questions),
  }));

  const completed = learners.reduce(
    (sum, learner) => sum + learner.progress.completedDays,
    0
  );
  const quizScore = learners.reduce((sum, learner) => sum + learner._quizScore, 0);
  const quizQuestions = learners.reduce(
    (sum, learner) => sum + learner._quizQuestions,
    0
  );

  const summary = {
    assignedLearners: learners.length,
    completedLearnerDays: completed,
    totalLearnerDays: learners.length * 90,
    averageCompletionPercentage: learners.length
      ? Math.round((completed / (learners.length * 90)) * 100)
      : 0,
    verifiedXpTotal: learners.reduce(
      (sum, learner) => sum + learner.xp.verifiedTotal,
      0
    ),
    verifiedXpInRange: learners.reduce(
      (sum, learner) => sum + learner.xp.verifiedInRange,
      0
    ),
    quiz: {
      startedAttempts: learners.reduce(
        (sum, learner) => sum + learner.quiz.startedAttempts,
        0
      ),
      submittedAttempts: learners.reduce(
        (sum, learner) => sum + learner.quiz.submittedAttempts,
        0
      ),
      averagePercentage: quizQuestions
        ? Math.round((quizScore / quizQuestions) * 100)
        : null,
    },
    projects: summarizeProjects(
      (["submitted", "changes_requested", "approved", "rejected"] as const).map(
        (status) => ({
          status,
          count: learners.reduce(
            (sum, learner) => sum + learner.projects.byStatus[status],
            0
          ),
        })
      ),
      {
        versions: learners.reduce(
          (sum, learner) => sum + learner.projects.versionsSubmittedInRange,
          0
        ),
        reviews: learners.reduce(
          (sum, learner) => sum + learner.projects.reviewsInRange,
          0
        ),
        approved: learners.reduce(
          (sum, learner) => sum + learner.projects.reviewDecisionsInRange.approved,
          0
        ),
        changesRequested: 0,
        rejected: 0,
      }
    ),
  };

  return {
    role: "mentor" as const,
    summary,
    learners: learners.map(({ _quizScore, _quizQuestions, ...learner }) => learner),
    completionDateNote:
      "Completion-date filtering is unavailable because reliable completion timestamps are not stored.",
  };
}
