import { NextRequest, NextResponse } from "next/server";
import { currentOrganizationContext, currentUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { parseReportRange, summarizeCompletion, summarizeProjects, summarizeQuiz } from "@/lib/reporting";
import { resolveProjectScope, type ProjectScope } from "@/lib/project-scope";
import type { PoolClient } from "pg";

export const runtime = "nodejs";

type MentorReportRow = {
  learner_id: string; full_name: string; email: string; last_active_at: Date | string | null;
  completed: number; saved_period: number; last_saved: Date | string | null;
  xp_total: number; xp_period: number; quiz_started: number; quiz_submitted: number;
  quiz_in_progress: number; quiz_abandoned: number; quiz_score: number; quiz_questions: number;
  project_submitted: number; project_changes: number; project_approved: number; project_rejected: number;
  version_period: number; review_period: number; review_approved: number; review_changes: number; review_rejected: number;
};

export async function GET(request: NextRequest) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign-in required." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
    const parsed = parseReportRange(request.nextUrl.searchParams);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    const context = await currentOrganizationContext().catch(() => null);
    const role = context?.membershipRole ?? user.role;
    if (role !== "student" && role !== "mentor") return NextResponse.json({ error: "Sign-in required." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    const client = await pool.connect();
    try {
      // Row locks keep the selected session membership valid through this
      // consistent, read-only-by-query report transaction.
      await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const scope = await resolveProjectScope(client, user, role, "share", context);
      if (!scope) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "Report access is unavailable." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
      }
      const report = scope.role === "student"
        ? await getStudentReport(client, scope, parsed.range)
        : await getMentorReport(client, scope, parsed.range);
      await client.query("COMMIT");
      return NextResponse.json({ range: parsed.range, ...report }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: "Could not load reports." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    } finally { client.release(); }
  } catch {
    return NextResponse.json({ error: "Could not load reports." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}

function scopeValues(scope: ProjectScope, range: { fromTimestamp: string; toExclusiveTimestamp: string }) {
  return [scope.accountId, scope.kind === "tenant" ? scope.organizationId : null,
    scope.kind === "tenant" ? scope.membershipId : null, range.fromTimestamp, range.toExclusiveTimestamp];
}

function scopedIdentity(alias: string) {
  return `${alias}.learner_id=$1 AND ${alias}.organization_id IS NOT DISTINCT FROM $2::uuid
    AND ${alias}.learner_membership_id IS NOT DISTINCT FROM $3::uuid`;
}

async function getStudentReport(client: PoolClient, scope: ProjectScope, range: { fromTimestamp: string; toExclusiveTimestamp: string }) {
  const values = scopeValues(scope, range);
  const identity = scopedIdentity("p");
  const progress = await client.query(
    `SELECT COUNT(*) FILTER (WHERE status='completed')::int AS completed_days,
            COUNT(*) FILTER (WHERE updated_at >= $4 AND updated_at < $5)::int AS saved_days_in_range,
            MAX(updated_at) AS last_saved_at
       FROM dataquest.dq_day_progress p WHERE ${identity}`, values);
  const xp = await client.query(
    `SELECT COALESCE(SUM(xp_amount),0)::int AS verified_total,
            COALESCE(SUM(xp_amount) FILTER (WHERE awarded_at >= $4 AND awarded_at < $5),0)::int AS verified_in_range
       FROM dataquest.dq_xp_awards x WHERE ${scopedIdentity("x")}`, values);
  const quiz = await client.query(
    `SELECT COUNT(*) FILTER (WHERE started_at >= $4 AND started_at < $5)::int AS started_attempts,
            COUNT(*) FILTER (WHERE status='submitted' AND submitted_at >= $4 AND submitted_at < $5)::int AS submitted_attempts,
            COUNT(*) FILTER (WHERE status='in_progress' AND started_at >= $4 AND started_at < $5)::int AS in_progress_attempts,
            COUNT(*) FILTER (WHERE status='abandoned' AND started_at >= $4 AND started_at < $5)::int AS abandoned_attempts,
            COALESCE(SUM(score) FILTER (WHERE status='submitted' AND submitted_at >= $4 AND submitted_at < $5),0)::int AS score_total,
            COALESCE(SUM(total_questions) FILTER (WHERE status='submitted' AND submitted_at >= $4 AND submitted_at < $5),0)::int AS question_total
       FROM dataquest.dq_quiz_attempts q WHERE ${scopedIdentity("q")}`, values);
  const attempts = await client.query(
    `SELECT id,day_number AS day,status,score,total_questions AS total,started_at,submitted_at,
            CASE WHEN status='submitted' AND total_questions > 0 THEN ROUND(score::numeric / total_questions * 100)::int ELSE NULL END AS percentage
       FROM dataquest.dq_quiz_attempts q
      WHERE ${scopedIdentity("q")} AND started_at >= $4 AND started_at < $5
      ORDER BY started_at DESC LIMIT 500`, values);
  const statuses = await client.query(
    `SELECT status,COUNT(*)::int AS count FROM dataquest.dq_project_submissions s
      WHERE ${scopedIdentity("s")} GROUP BY status`, values);
  const projectEvents = await client.query(
    `SELECT (SELECT COUNT(*)::int FROM dataquest.dq_project_submission_versions v
       JOIN dataquest.dq_project_submissions vs ON vs.id=v.submission_id
        AND v.organization_id IS NOT DISTINCT FROM vs.organization_id
        AND v.learner_membership_id IS NOT DISTINCT FROM vs.learner_membership_id
        AND (vs.organization_id IS NULL OR v.learner_id=vs.learner_id)
       WHERE ${scopedIdentity("vs")} AND v.submitted_at >= $4 AND v.submitted_at < $5) AS versions,
      COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5)::int AS reviews,
      COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5 AND r.decision='approved')::int AS approved,
      COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5 AND r.decision='changes_requested')::int AS changes_requested,
      COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5 AND r.decision='rejected')::int AS rejected
       FROM dataquest.dq_project_reviews r
       JOIN dataquest.dq_project_submissions s ON s.id=r.submission_id
        AND r.organization_id IS NOT DISTINCT FROM s.organization_id
        AND r.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id
        AND (s.organization_id IS NULL OR r.learner_id=s.learner_id)
      WHERE ${scopedIdentity("s")}`, values);
  const p = progress.rows[0]; const q = quiz.rows[0]; const x = xp.rows[0];
  return {
    role: "student",
    progress: { ...summarizeCompletion(p.completed_days), savedDaysInRange: p.saved_days_in_range, lastSavedAt: p.last_saved_at,
      completionDateNote: "Completion dates are not stored. Completed-day totals are all-time; saved activity is not treated as completion." },
    xp: { verifiedTotal: x.verified_total, verifiedInRange: x.verified_in_range, source: "dq_xp_awards" },
    quiz: { ...summarizeQuiz(q), attempts: attempts.rows },
    projects: summarizeProjects(statuses.rows, projectEvents.rows[0]),
  };
}

async function getMentorReport(client: PoolClient, scope: ProjectScope, range: { fromTimestamp: string; toExclusiveTimestamp: string }) {
  const tenant = scope.kind === "tenant";
  const values = scopeValues(scope, range);
  const assignedCte = tenant
    ? `SELECT l.id,l.full_name,l.email,NULL::timestamptz AS legacy_last_active,
              a.organization_id,a.learner_membership_id
         FROM dataquest.dq_mentor_learner_assignments a
         JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.account_status='active'
         JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
          AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
          AND lm.role='student' AND lm.status='active'
         JOIN dataquest.dq_organizations o ON o.id=a.organization_id AND o.status='approved'
        WHERE a.mentor_id=$1 AND a.organization_id=$2 AND a.mentor_membership_id=$3
          AND a.learner_membership_id=lm.id`
    : `SELECT l.id,l.full_name,l.email,l.last_active_at AS legacy_last_active,
              a.organization_id,a.learner_membership_id
         FROM dataquest.dq_mentor_learner_assignments a
         JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.role='student' AND l.account_status='active'
        WHERE a.mentor_id=$1 AND a.organization_id IS NULL
          AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
          AND $2::uuid IS NULL AND $3::uuid IS NULL`;
  const result = await client.query<MentorReportRow>(
    `WITH assigned AS (${assignedCte}), progress AS (
       SELECT p.learner_id,p.organization_id,p.learner_membership_id,
         COUNT(*) FILTER (WHERE p.status='completed')::int completed,
         COUNT(*) FILTER (WHERE p.updated_at >= $4 AND p.updated_at < $5)::int saved_period,MAX(p.updated_at) last_saved
       FROM dataquest.dq_day_progress p JOIN assigned a ON a.id=p.learner_id
        AND p.organization_id IS NOT DISTINCT FROM a.organization_id
        AND p.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
       GROUP BY p.learner_id,p.organization_id,p.learner_membership_id
     ), xp AS (
       SELECT x.learner_id,x.organization_id,x.learner_membership_id,COALESCE(SUM(x.xp_amount),0)::int total,
         COALESCE(SUM(x.xp_amount) FILTER (WHERE x.awarded_at >= $4 AND x.awarded_at < $5),0)::int period
       FROM dataquest.dq_xp_awards x JOIN assigned a ON a.id=x.learner_id
        AND x.organization_id IS NOT DISTINCT FROM a.organization_id
        AND x.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
       GROUP BY x.learner_id,x.organization_id,x.learner_membership_id
     ), quiz AS (
       SELECT q.learner_id,q.organization_id,q.learner_membership_id,
         COUNT(*) FILTER (WHERE q.started_at >= $4 AND q.started_at < $5)::int started,
         COUNT(*) FILTER (WHERE q.status='submitted' AND q.submitted_at >= $4 AND q.submitted_at < $5)::int submitted,
         COUNT(*) FILTER (WHERE q.status='in_progress' AND q.started_at >= $4 AND q.started_at < $5)::int in_progress,
         COUNT(*) FILTER (WHERE q.status='abandoned' AND q.started_at >= $4 AND q.started_at < $5)::int abandoned,
         COALESCE(SUM(q.score) FILTER (WHERE q.status='submitted' AND q.submitted_at >= $4 AND q.submitted_at < $5),0)::int score_total,
         COALESCE(SUM(q.total_questions) FILTER (WHERE q.status='submitted' AND q.submitted_at >= $4 AND q.submitted_at < $5),0)::int question_total
       FROM dataquest.dq_quiz_attempts q JOIN assigned a ON a.id=q.learner_id
        AND q.organization_id IS NOT DISTINCT FROM a.organization_id
        AND q.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
       GROUP BY q.learner_id,q.organization_id,q.learner_membership_id
     ), projects AS (
       SELECT s.learner_id,s.organization_id,s.learner_membership_id,COUNT(*)::int total,
         COUNT(*) FILTER (WHERE s.status='submitted')::int submitted,
         COUNT(*) FILTER (WHERE s.status='changes_requested')::int changes_requested,
         COUNT(*) FILTER (WHERE s.status='approved')::int approved,
         COUNT(*) FILTER (WHERE s.status='rejected')::int rejected
       FROM dataquest.dq_project_submissions s JOIN assigned a ON a.id=s.learner_id
        AND s.organization_id IS NOT DISTINCT FROM a.organization_id
        AND s.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
       GROUP BY s.learner_id,s.organization_id,s.learner_membership_id
     ), versions AS (
       SELECT s.learner_id,s.organization_id,s.learner_membership_id,
         COUNT(*) FILTER (WHERE v.submitted_at >= $4 AND v.submitted_at < $5)::int period
       FROM dataquest.dq_project_submissions s JOIN assigned a ON a.id=s.learner_id
        AND s.organization_id IS NOT DISTINCT FROM a.organization_id
        AND s.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
       LEFT JOIN dataquest.dq_project_submission_versions v ON v.submission_id=s.id
        AND v.organization_id IS NOT DISTINCT FROM s.organization_id
        AND v.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id
        AND (s.organization_id IS NULL OR v.learner_id=s.learner_id)
       GROUP BY s.learner_id,s.organization_id,s.learner_membership_id
     ), reviews AS (
       SELECT s.learner_id,s.organization_id,s.learner_membership_id,
         COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5)::int period,
         COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5 AND r.decision='approved')::int approved,
         COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5 AND r.decision='changes_requested')::int changes_requested,
         COUNT(*) FILTER (WHERE r.created_at >= $4 AND r.created_at < $5 AND r.decision='rejected')::int rejected
       FROM dataquest.dq_project_reviews r JOIN dataquest.dq_project_submissions s ON s.id=r.submission_id
        AND r.organization_id IS NOT DISTINCT FROM s.organization_id
        AND r.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id
        AND (s.organization_id IS NULL OR r.learner_id=s.learner_id)
       JOIN assigned a ON a.id=s.learner_id AND a.organization_id IS NOT DISTINCT FROM s.organization_id
        AND a.learner_membership_id IS NOT DISTINCT FROM s.learner_membership_id
       GROUP BY s.learner_id,s.organization_id,s.learner_membership_id
     )
     SELECT a.id learner_id,a.full_name,a.email,COALESCE(p.last_saved,a.legacy_last_active) last_active_at,
       COALESCE(p.completed,0)::int completed,COALESCE(p.saved_period,0)::int saved_period,p.last_saved,
       COALESCE(x.total,0)::int xp_total,COALESCE(x.period,0)::int xp_period,
       COALESCE(q.started,0)::int quiz_started,COALESCE(q.submitted,0)::int quiz_submitted,
       COALESCE(q.in_progress,0)::int quiz_in_progress,COALESCE(q.abandoned,0)::int quiz_abandoned,
       COALESCE(q.score_total,0)::int quiz_score,COALESCE(q.question_total,0)::int quiz_questions,
       COALESCE(pr.submitted,0)::int project_submitted,COALESCE(pr.changes_requested,0)::int project_changes,
       COALESCE(pr.approved,0)::int project_approved,COALESCE(pr.rejected,0)::int project_rejected,
       COALESCE(v.period,0)::int version_period,COALESCE(r.period,0)::int review_period,
       COALESCE(r.approved,0)::int review_approved,COALESCE(r.changes_requested,0)::int review_changes,
       COALESCE(r.rejected,0)::int review_rejected
     FROM assigned a
     LEFT JOIN progress p ON p.learner_id=a.id AND p.organization_id IS NOT DISTINCT FROM a.organization_id AND p.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
     LEFT JOIN xp x ON x.learner_id=a.id AND x.organization_id IS NOT DISTINCT FROM a.organization_id AND x.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
     LEFT JOIN quiz q ON q.learner_id=a.id AND q.organization_id IS NOT DISTINCT FROM a.organization_id AND q.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
     LEFT JOIN projects pr ON pr.learner_id=a.id AND pr.organization_id IS NOT DISTINCT FROM a.organization_id AND pr.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
     LEFT JOIN versions v ON v.learner_id=a.id AND v.organization_id IS NOT DISTINCT FROM a.organization_id AND v.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
     LEFT JOIN reviews r ON r.learner_id=a.id AND r.organization_id IS NOT DISTINCT FROM a.organization_id AND r.learner_membership_id IS NOT DISTINCT FROM a.learner_membership_id
     ORDER BY a.full_name,a.id`, values);

  const learners = result.rows.map((row) => ({
    learnerId: row.learner_id, name: row.full_name, email: row.email, lastActiveAt: row.last_active_at,
    progress: { ...summarizeCompletion(row.completed), savedDaysInRange: row.saved_period, lastSavedAt: row.last_saved,
      completionDateNote: "Completion dates are not stored; saved activity is not treated as completion." },
    xp: { verifiedTotal: row.xp_total, verifiedInRange: row.xp_period },
    quiz: summarizeQuiz({ startedAttempts: row.quiz_started, submittedAttempts: row.quiz_submitted,
      inProgressAttempts: row.quiz_in_progress, abandonedAttempts: row.quiz_abandoned,
      scoreTotal: row.quiz_score, questionTotal: row.quiz_questions }),
    projects: summarizeProjects([
      { status: "submitted", count: row.project_submitted }, { status: "changes_requested", count: row.project_changes },
      { status: "approved", count: row.project_approved }, { status: "rejected", count: row.project_rejected },
    ], { versions: row.version_period, reviews: row.review_period, approved: row.review_approved,
      changesRequested: row.review_changes, rejected: row.review_rejected }),
    _quizScore: Number(row.quiz_score), _quizQuestions: Number(row.quiz_questions),
  }));
  const completed = learners.reduce((sum, learner) => sum + learner.progress.completedDays, 0);
  const quizScore = learners.reduce((sum, learner) => sum + learner._quizScore, 0);
  const quizQuestions = learners.reduce((sum, learner) => sum + learner._quizQuestions, 0);
  const summary = {
    assignedLearners: learners.length,
    completedLearnerDays: completed,
    totalLearnerDays: learners.length * 90,
    averageCompletionPercentage: learners.length ? Math.round(completed / (learners.length * 90) * 100) : 0,
    verifiedXpTotal: learners.reduce((sum, learner) => sum + learner.xp.verifiedTotal, 0),
    verifiedXpInRange: learners.reduce((sum, learner) => sum + learner.xp.verifiedInRange, 0),
    quiz: { startedAttempts: learners.reduce((sum, learner) => sum + learner.quiz.startedAttempts, 0),
      submittedAttempts: learners.reduce((sum, learner) => sum + learner.quiz.submittedAttempts, 0),
      averagePercentage: quizQuestions ? Math.round(quizScore / quizQuestions * 100) : null },
    projects: summarizeProjects(["submitted", "changes_requested", "approved", "rejected"].map((status) => ({
      status, count: learners.reduce((sum, learner) => sum + learner.projects.byStatus[status as keyof typeof learner.projects.byStatus], 0),
    })), {
      versions: learners.reduce((sum, learner) => sum + learner.projects.versionsSubmittedInRange, 0),
      reviews: learners.reduce((sum, learner) => sum + learner.projects.reviewsInRange, 0),
      approved: learners.reduce((sum, learner) => sum + learner.projects.reviewDecisionsInRange.approved, 0),
      changesRequested: learners.reduce((sum, learner) => sum + learner.projects.reviewDecisionsInRange.changes_requested, 0),
      rejected: learners.reduce((sum, learner) => sum + learner.projects.reviewDecisionsInRange.rejected, 0),
    }),
  };
  return { role: "mentor", summary, learners: learners.map(({ _quizScore, _quizQuestions, ...learner }) => learner),
    completionDateNote: "Completion-date filtering is unavailable because reliable completion timestamps are not stored." };
}
