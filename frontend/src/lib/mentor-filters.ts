export const INACTIVE_CHECKIN_DAYS = 3;
export const CHECKIN_QUIZ_THRESHOLD = 70;

export type LearnerFilterKey = "all" | "needs_check_in" | "has_projects";

export type LearnerFilterable = {
  email: string;
  full_name: string;
  last_active_at: string;
  avg_quiz_pct: number | null;
  projects_submitted: number;
  submissions?: Array<{ is_project: boolean }>;
};

export function learnerNeedsCheckIn(
  learner: Pick<LearnerFilterable, "last_active_at" | "avg_quiz_pct">,
  nowMs: number = Date.now()
): boolean {
  const cutoffMs = INACTIVE_CHECKIN_DAYS * 24 * 60 * 60 * 1000;
  const lastMs = new Date(learner.last_active_at).getTime();
  const stale = !Number.isNaN(lastMs) && nowMs - lastMs >= cutoffMs;
  const lowQuiz =
    learner.avg_quiz_pct !== null &&
    learner.avg_quiz_pct < CHECKIN_QUIZ_THRESHOLD;
  return stale || lowQuiz;
}

export function learnerHasProjectSubmissions(
  learner: Pick<LearnerFilterable, "projects_submitted" | "submissions">
): boolean {
  if ((learner.projects_submitted || 0) > 0) return true;
  return Boolean(learner.submissions?.some((s) => s.is_project));
}

export function filterLearners<T extends LearnerFilterable>(
  learners: T[],
  options: {
    filter: LearnerFilterKey;
    query: string;
    nowMs?: number;
  }
): T[] {
  const { filter, query, nowMs = Date.now() } = options;
  const q = query.trim().toLowerCase();

  return learners.filter((learner) => {
    if (filter === "needs_check_in" && !learnerNeedsCheckIn(learner, nowMs)) {
      return false;
    }
    if (
      filter === "has_projects" &&
      !learnerHasProjectSubmissions(learner)
    ) {
      return false;
    }
    if (!q) return true;
    return (
      learner.full_name.toLowerCase().includes(q) ||
      learner.email.toLowerCase().includes(q)
    );
  });
}
