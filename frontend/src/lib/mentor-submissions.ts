export type SubmissionFilterKey = "all" | "pending" | "reviewed";

export type MentorSubmissionRecord = {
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

export type SubmissionOverviewStats = {
  total: number;
  pending: number;
  reviewed: number;
  projects: number;
  tasks: number;
};

export function computeSubmissionOverview(
  submissions: MentorSubmissionRecord[]
): SubmissionOverviewStats {
  let pending = 0;
  let reviewed = 0;
  let projects = 0;
  let tasks = 0;

  for (const s of submissions) {
    if (s.review_status === "reviewed") reviewed += 1;
    else pending += 1;
    if (s.is_project) projects += 1;
    else tasks += 1;
  }

  return {
    total: submissions.length,
    pending,
    reviewed,
    projects,
    tasks,
  };
}

export function filterSubmissions(
  submissions: MentorSubmissionRecord[],
  options: {
    filter: SubmissionFilterKey;
    query: string;
  }
): MentorSubmissionRecord[] {
  const { filter, query } = options;
  const q = query.trim().toLowerCase();

  return submissions.filter((s) => {
    if (filter === "pending" && s.review_status !== "pending") return false;
    if (filter === "reviewed" && s.review_status !== "reviewed") return false;
    if (!q) return true;

    const typeLabel = s.is_project ? "project" : "practical task";
    return (
      s.learner_name.toLowerCase().includes(q) ||
      s.learner_email.toLowerCase().includes(q) ||
      s.title.toLowerCase().includes(q) ||
      `day ${s.day}`.includes(q) ||
      String(s.day) === q ||
      typeLabel.includes(q) ||
      s.task_response.toLowerCase().includes(q)
    );
  });
}
