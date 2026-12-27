import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { getAllLessonsSummary } from "@/lib/curriculum";

export const runtime = "nodejs";

type QuizAttemptDetail = {
  day: number;
  title: string;
  attempt_number: number;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  xp_awarded: number;
  submitted_at: string;
};

type TaskSubmissionDetail = {
  submission_id: string;
  learner_email: string;
  learner_name: string;
  day: number;
  title: string;
  is_project: boolean;
  status: string;
  task_response: string;
  xp_earned: number;
  updated_at: string;
  review_status: "pending" | "reviewed";
  mentor_feedback: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
};

export async function GET() {
  const user = await currentUser("mentor");
  if (user?.role !== "mentor") {
    return NextResponse.json(
      { error: "Mentor sign-in required." },
      { status: 401 }
    );
  }

  const summaries = getAllLessonsSummary();
  const titleByDay = new Map<number, string>(
    summaries.map((d) => [d.day, d.title.replace("PROJECT: ", "")])
  );
  const projectDays = summaries
    .filter((d) => d.kind === "project")
    .map((d) => d.day);
  const projectDaySet = new Set<number>(projectDays);

  try {
    const [
      learnersRes,
      pendingRes,
      quizzesRes,
      submissionsRes,
      submissionStatsRes,
      notesRes,
    ] = await Promise.all([
        pool.query<{
          email: string;
          full_name: string;
          last_active_at: string;
          days_started: number;
          days_completed: number;
          xp: number;
          projects_submitted: number;
          tasks_submitted: number;
          quizzes_completed: number;
          avg_quiz_pct: number | null;
        }>(
          `WITH latest_quizzes AS (
             SELECT DISTINCT ON (learner_id, day_number)
                    learner_id, day_number, percentage
             FROM dataquest.dq_quiz_attempts
             ORDER BY learner_id, day_number, attempt_number DESC, submitted_at DESC
           ),
           quiz_summary AS (
             SELECT learner_id,
                    COUNT(*)::int AS quizzes_completed,
                    ROUND(AVG(percentage))::int AS avg_quiz_pct
             FROM latest_quizzes
             GROUP BY learner_id
           )
           SELECT l.email,
                  l.full_name,
                  l.last_active_at,
                  COUNT(d.*)::int AS days_started,
                  COUNT(d.*) FILTER (WHERE d.status = 'completed')::int AS days_completed,
                  COALESCE(SUM(d.xp_earned), 0)::int AS xp,
                  COUNT(d.*) FILTER (
                    WHERE d.day_number = ANY($1::int[])
                      AND length(trim(d.task_response)) > 0
                  )::int AS projects_submitted,
                  COUNT(d.*) FILTER (
                    WHERE length(trim(d.task_response)) > 0
                  )::int AS tasks_submitted,
                  COALESCE(qs.quizzes_completed, 0)::int AS quizzes_completed,
                  qs.avg_quiz_pct
           FROM dataquest.dq_learners l
           LEFT JOIN dataquest.dq_day_progress d ON d.learner_id = l.id
           LEFT JOIN quiz_summary qs ON qs.learner_id = l.id
           WHERE l.role = 'student' AND l.account_status = 'active'
           GROUP BY l.id, qs.quizzes_completed, qs.avg_quiz_pct
           ORDER BY l.last_active_at DESC
           LIMIT 100`,
          [projectDays]
        ),
        pool.query<{
          id: string;
          email: string;
          full_name: string;
          phone: string;
          created_at: string;
        }>(
          `SELECT id, email, full_name, phone, created_at
           FROM dataquest.dq_learners
           WHERE role = 'student' AND account_status = 'pending'
           ORDER BY created_at ASC`
        ),
        pool.query<{
          learner_email: string;
          day: number;
          attempt_number: number;
          score: number;
          total: number;
          percentage: number;
          passed: boolean;
          xp_awarded: number;
          submitted_at: string;
        }>(
          `SELECT l.email AS learner_email,
                  q.day_number AS day,
                  q.attempt_number,
                  q.score,
                  q.total,
                  q.percentage,
                  q.passed,
                  q.xp_awarded,
                  q.submitted_at
           FROM dataquest.dq_quiz_attempts q
           JOIN dataquest.dq_learners l ON l.id = q.learner_id
           WHERE l.role = 'student' AND l.account_status = 'active'
           ORDER BY q.submitted_at DESC
           LIMIT 500`
        ),
        pool.query<{
          submission_id: string;
          learner_email: string;
          learner_name: string;
          day: number;
          status: string;
          task_response: string;
          xp_earned: number;
          updated_at: string;
          review_status: "pending" | "reviewed";
          mentor_feedback: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
        }>(
          `SELECT d.id AS submission_id,
                  l.email AS learner_email,
                  l.full_name AS learner_name,
                  d.day_number AS day,
                  d.status,
                  d.task_response,
                  d.xp_earned,
                  d.updated_at,
                  d.review_status,
                  d.mentor_feedback,
                  d.reviewed_by,
                  d.reviewed_at
           FROM dataquest.dq_day_progress d
           JOIN dataquest.dq_learners l ON l.id = d.learner_id
           WHERE l.role = 'student'
             AND l.account_status = 'active'
             AND length(trim(d.task_response)) > 0
           ORDER BY (d.review_status = 'pending') DESC, d.updated_at DESC
           LIMIT 500`
        ),
        pool.query<{
          total: number;
          pending_reviews: number;
          reviewed: number;
          project_submissions: number;
          task_submissions: number;
        }>(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE d.review_status = 'pending')::int AS pending_reviews,
                  COUNT(*) FILTER (WHERE d.review_status = 'reviewed')::int AS reviewed,
                  COUNT(*) FILTER (WHERE d.day_number = ANY($1::int[]))::int AS project_submissions,
                  COUNT(*) FILTER (WHERE NOT (d.day_number = ANY($1::int[])))::int AS task_submissions
           FROM dataquest.dq_day_progress d
           JOIN dataquest.dq_learners l ON l.id = d.learner_id
           WHERE l.role = 'student'
             AND l.account_status = 'active'
             AND length(trim(d.task_response)) > 0`,
          [projectDays]
        ),
        pool.query<{
          id: string;
          learner_email: string;
          learner_name: string;
          mentor_email: string;
          note: string;
          created_at: string;
        }>(
          `SELECT n.id,
                  l.email AS learner_email,
                  l.full_name AS learner_name,
                  n.mentor_email,
                  n.note,
                  n.created_at
           FROM dataquest.dq_mentor_notes n
           JOIN dataquest.dq_learners l ON l.id = n.learner_id
           WHERE l.role = 'student'
           ORDER BY n.created_at DESC
           LIMIT 50`
        ),
      ]);

    const quizzesByEmail = new Map<string, QuizAttemptDetail[]>();
    for (const q of quizzesRes.rows) {
      const list = quizzesByEmail.get(q.learner_email) ?? [];
      if (list.length < 15) {
        list.push({
          day: q.day,
          title: titleByDay.get(q.day) ?? `Day ${q.day}`,
          attempt_number: q.attempt_number,
          score: q.score,
          total: q.total,
          percentage: q.percentage,
          passed: q.passed,
          xp_awarded: q.xp_awarded,
          submitted_at: q.submitted_at,
        });
        quizzesByEmail.set(q.learner_email, list);
      }
    }

    const allSubmissions: TaskSubmissionDetail[] = [];
    const submissionsByEmail = new Map<string, TaskSubmissionDetail[]>();
    for (const s of submissionsRes.rows) {
      const item: TaskSubmissionDetail = {
        submission_id: s.submission_id,
        learner_email: s.learner_email,
        learner_name: s.learner_name,
        day: s.day,
        title: titleByDay.get(s.day) ?? `Day ${s.day}`,
        is_project: projectDaySet.has(s.day),
        status: s.status,
        task_response: s.task_response,
        xp_earned: s.xp_earned,
        updated_at: s.updated_at,
        review_status: s.review_status === "reviewed" ? "reviewed" : "pending",
        mentor_feedback: s.mentor_feedback ?? null,
        reviewed_by: s.reviewed_by ?? null,
        reviewed_at: s.reviewed_at ?? null,
      };
      allSubmissions.push(item);

      const list = submissionsByEmail.get(s.learner_email) ?? [];
      if (list.length < 20) {
        list.push(item);
        submissionsByEmail.set(s.learner_email, list);
      }
    }

    const learners = learnersRes.rows.map((l) => ({
      ...l,
      recent_quizzes: quizzesByEmail.get(l.email) ?? [],
      submissions: submissionsByEmail.get(l.email) ?? [],
    }));

    const statsRow = submissionStatsRes.rows[0] ?? {
      total: 0,
      pending_reviews: 0,
      reviewed: 0,
      project_submissions: 0,
      task_submissions: 0,
    };

    return NextResponse.json({
      learners,
      pending: pendingRes.rows,
      submissions: allSubmissions,
      submissionStats: {
        total: statsRow.total,
        pending: statsRow.pending_reviews,
        reviewed: statsRow.reviewed,
        projects: statsRow.project_submissions,
        tasks: statsRow.task_submissions,
      },
      mentorNotes: notesRes.rows,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Mentor read failed", err);
    return NextResponse.json(
      {
        error: "Database unavailable",
        learners: [],
        pending: [],
        mentorNotes: [],
        updatedAt: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await currentUser("mentor");
  if (user?.role !== "mentor") {
    return NextResponse.json(
      { error: "Mentor sign-in required." },
      { status: 401 }
    );
  }

  const body = await request.json();

  if (body.action === "approve") {
    const id = String(body.id ?? "");
    if (!id) {
      return NextResponse.json(
        { error: "Student request id is required." },
        { status: 400 }
      );
    }
    const approved = await pool.query(
      `UPDATE dataquest.dq_learners
       SET account_status = 'active'
       WHERE id = $1 AND role = 'student' AND account_status = 'pending'
       RETURNING id, email, full_name`,
      [id]
    );
    if (!approved.rowCount) {
      return NextResponse.json(
        { error: "Pending student request not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ approved: approved.rows[0] });
  }

  if (body.action === "review_submission") {
    const submissionId = String(body.submissionId ?? "").trim();
    const feedback = String(body.feedback ?? "").trim().slice(0, 2000);
    if (!submissionId) {
      return NextResponse.json(
        { error: "Submission id is required." },
        { status: 400 }
      );
    }
    if (!feedback) {
      return NextResponse.json(
        { error: "Please enter mentor feedback before saving." },
        { status: 400 }
      );
    }

    try {
      const existingRes = await pool.query<{
        id: string;
        learner_email: string;
        learner_name: string;
        day: number;
        review_status: string;
        mentor_feedback: string | null;
      }>(
        `SELECT d.id,
                l.email AS learner_email,
                l.full_name AS learner_name,
                d.day_number AS day,
                d.review_status,
                d.mentor_feedback
         FROM dataquest.dq_day_progress d
         JOIN dataquest.dq_learners l ON l.id = d.learner_id
         WHERE d.id = $1
           AND l.role = 'student'
           AND length(trim(d.task_response)) > 0`,
        [submissionId]
      );

      if (!existingRes.rowCount) {
        return NextResponse.json(
          { error: "Student submission not found." },
          { status: 404 }
        );
      }

      const existing = existingRes.rows[0];
      if (
        existing.review_status === "reviewed" &&
        (existing.mentor_feedback ?? "").trim() === feedback
      ) {
        return NextResponse.json(
          {
            error:
              "This exact feedback is already saved. Edit your feedback text to update it.",
          },
          { status: 409 }
        );
      }

      // Only updates review columns; never touches original task_response.
      const updated = await pool.query<{
        submission_id: string;
        day: number;
        review_status: "pending" | "reviewed";
        mentor_feedback: string;
        reviewed_by: string;
        reviewed_at: string;
      }>(
        `UPDATE dataquest.dq_day_progress
         SET review_status = 'reviewed',
             mentor_feedback = $2,
             reviewed_by = $3,
             reviewed_at = now()
         WHERE id = $1
         RETURNING id AS submission_id, day_number AS day, review_status, mentor_feedback, reviewed_by, reviewed_at`,
        [submissionId, feedback, user.email]
      );

      const row = updated.rows[0];
      return NextResponse.json({
        submission: {
          ...row,
          learner_email: existing.learner_email,
          learner_name: existing.learner_name,
        },
      });
    } catch (err) {
      console.error("Save submission review failed", err);
      return NextResponse.json(
        { error: "Could not save submission feedback." },
        { status: 503 }
      );
    }
  }

  const learnerEmail = String(body.learnerEmail ?? "").trim().toLowerCase();
  const note = String(body.note ?? "").trim().slice(0, 2000);
  if (!learnerEmail || !note) {
    return NextResponse.json(
      { error: "Learner and note are required." },
      { status: 400 }
    );
  }

  try {
    const result = await pool.query<{
      id: string;
      created_at: string;
      learner_email: string;
      learner_name: string;
    }>(
      `INSERT INTO dataquest.dq_mentor_notes(learner_id, mentor_email, note)
       SELECT id, $2, $3
       FROM dataquest.dq_learners
       WHERE email = $1 AND role = 'student'
       RETURNING id, created_at,
         (SELECT email FROM dataquest.dq_learners WHERE email = $1 AND role = 'student') AS learner_email,
         (SELECT full_name FROM dataquest.dq_learners WHERE email = $1 AND role = 'student') AS learner_name`,
      [learnerEmail, user.email, note]
    );
    if (!result.rowCount) {
      return NextResponse.json(
        { error: "Learner not found yet." },
        { status: 404 }
      );
    }
    return NextResponse.json({ note: result.rows[0] });
  } catch (err) {
    console.error("Save mentor note failed", err);
    return NextResponse.json(
      { error: "Could not save mentor note." },
      { status: 503 }
    );
  }
}
