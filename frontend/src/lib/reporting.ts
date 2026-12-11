export type ReportRange = { from: string; to: string; fromTimestamp: string; toExclusiveTimestamp: string; timezone: "UTC" };
export type ReportRangeResult = { ok: true; range: ReportRange } | { ok: false; error: string };

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  if (year < 1 || year > 9998) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parseReportRange(params: URLSearchParams, now = new Date()): ReportRangeResult {
  for (const key of params.keys()) {
    if (key !== "from" && key !== "to") return { ok: false, error: "Only from and to date filters are supported." };
  }
  const fromValues = params.getAll("from");
  const toValues = params.getAll("to");
  if (fromValues.length > 1 || toValues.length > 1) return { ok: false, error: "Provide each date filter once." };

  let from = fromValues[0];
  let to = toValues[0];
  if (!from && !to) {
    to = now.toISOString().slice(0, 10);
    const start = new Date(`${to}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - 29);
    from = start.toISOString().slice(0, 10);
  } else if (!from || !to) {
    return { ok: false, error: "Provide both from and to dates." };
  }

  if (!validDate(from) || !validDate(to) || from > to) return { ok: false, error: "Provide a valid UTC date range." };
  const fromDate = new Date(`${from}T00:00:00.000Z`);
  const endDate = new Date(`${to}T00:00:00.000Z`);
  endDate.setUTCDate(endDate.getUTCDate() + 1);
  const days = (endDate.valueOf() - fromDate.valueOf()) / 86_400_000;
  if (days > 366) return { ok: false, error: "Date ranges are limited to 366 days." };
  return {
    ok: true,
    range: {
      from,
      to,
      fromTimestamp: `${from}T00:00:00.000Z`,
      toExclusiveTimestamp: endDate.toISOString(),
      timezone: "UTC",
    },
  };
}

function nonNegativeInteger(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}

export function summarizeCompletion(completed: unknown) {
  const completedDays = Math.min(90, nonNegativeInteger(completed));
  return { totalDays: 90, completedDays, remainingDays: 90 - completedDays, completionPercentage: Math.round((completedDays / 90) * 100) };
}

export function summarizeQuiz(metrics: {
  startedAttempts?: unknown;
  submittedAttempts?: unknown;
  inProgressAttempts?: unknown;
  abandonedAttempts?: unknown;
  scoreTotal?: unknown;
  questionTotal?: unknown;
}) {
  const startedAttempts = nonNegativeInteger(metrics.startedAttempts);
  const submittedAttempts = nonNegativeInteger(metrics.submittedAttempts);
  const questionTotal = nonNegativeInteger(metrics.questionTotal);
  const scoreTotal = Math.min(questionTotal, nonNegativeInteger(metrics.scoreTotal));
  return {
    startedAttempts,
    submittedAttempts,
    inProgressAttempts: nonNegativeInteger(metrics.inProgressAttempts),
    abandonedAttempts: nonNegativeInteger(metrics.abandonedAttempts),
    averagePercentage: questionTotal ? Math.round((scoreTotal / questionTotal) * 100) : null,
  };
}

const PROJECT_STATUSES = ["submitted", "changes_requested", "approved", "rejected"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export function summarizeProjects(rows: Array<{ status: string; count: unknown }>, period: { versions?: unknown; reviews?: unknown; approved?: unknown; changesRequested?: unknown; rejected?: unknown }) {
  const statusCounts: Record<ProjectStatus, number> = { submitted: 0, changes_requested: 0, approved: 0, rejected: 0 };
  for (const row of rows) if (PROJECT_STATUSES.includes(row.status as ProjectStatus)) statusCounts[row.status as ProjectStatus] = nonNegativeInteger(row.count);
  return {
    totalSubmissions: Object.values(statusCounts).reduce((sum, value) => sum + value, 0),
    byStatus: statusCounts,
    versionsSubmittedInRange: nonNegativeInteger(period.versions),
    reviewsInRange: nonNegativeInteger(period.reviews),
    reviewDecisionsInRange: {
      approved: nonNegativeInteger(period.approved),
      changes_requested: nonNegativeInteger(period.changesRequested),
      rejected: nonNegativeInteger(period.rejected),
    },
  };
}
