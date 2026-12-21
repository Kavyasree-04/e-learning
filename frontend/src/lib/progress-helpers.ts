export const MIN_PRACTICAL_TASK_LENGTH = 10;

export type ProgressRequirementRow = {
  day: number;
  status: string;
  task_response?: string | null;
  quiz_completed?: boolean | null;
};

export function computeMaxUnlockedDay(
  rows: Array<{ day: number; status: string }>
): number {
  const completed = new Set(
    rows.filter((r) => r.status === "completed").map((r) => r.day)
  );
  let unlocked = 1;
  while (unlocked < 90 && completed.has(unlocked)) {
    unlocked += 1;
  }
  return unlocked;
}

export function isTaskRequirementMet(
  kind: "lesson" | "boss" | "project",
  row?: ProgressRequirementRow
): boolean {
  if (kind === "boss") return true;
  return (row?.task_response?.trim().length ?? 0) >= MIN_PRACTICAL_TASK_LENGTH;
}

export function isQuizRequirementMet(
  row?: ProgressRequirementRow,
  hasScoredQuiz?: boolean
): boolean {
  return Boolean(row?.quiz_completed) || Boolean(hasScoredQuiz);
}

export type StudentLatestActivity = {
  day: number;
  title: string;
  activityType: "quiz" | "task" | "progress";
  timestamp: string;
};

export type StudentProgressOverview = {
  totalDays: number;
  completedCount: number;
  inProgressCount: number;
  daysRemaining: number;
  nextAvailableDay: number;
  lockedCount: number;
  completionPct: number;
  latestActivity: StudentLatestActivity | null;
};

export type WorldMilestoneEntry<TWorld = unknown> = {
  world: TWorld;
  totalDays: number;
  completedCount: number;
  daysRemaining: number;
  pct: number;
  earned: boolean;
};

export type StudentMilestoneSummary<TWorld = unknown> = {
  earnedWorlds: WorldMilestoneEntry<TWorld>[];
  upcomingWorlds: WorldMilestoneEntry<TWorld>[];
  nextMilestoneWorld: WorldMilestoneEntry<TWorld> | null;
};

/**
 * Early test/legacy rows can have `status = 'completed'` without a saved
 * task write-up / quiz completion, or sit beyond a sequential gap (`day > maxUnlockedDay`).
 */
export function isLegacyOrPartialCompletion(
  day: number,
  kind: "lesson" | "boss" | "project",
  maxUnlockedDay: number,
  row?: ProgressRequirementRow,
  hasScoredQuiz?: boolean
): boolean {
  if (row?.status !== "completed") return false;
  if (day > maxUnlockedDay) return true;
  const taskOk = isTaskRequirementMet(kind, row);
  const quizOk = isQuizRequirementMet(row, hasScoredQuiz);
  return !taskOk || !quizOk;
}

export function computeStudentProgressOverview(params: {
  totalDays?: number;
  progress: Array<{
    day: number;
    status: string;
    task_response?: string | null;
    updated_at?: string | null;
  }>;
  quizAttempts: Array<{
    day: number;
    submitted_at?: string | null;
  }>;
  titleByDay?: Map<number, string>;
}): StudentProgressOverview {
  const totalDays = params.totalDays ?? 90;
  const progressByDay = new Map<number, (typeof params.progress)[number]>();
  for (const row of params.progress) {
    if (row.day >= 1 && row.day <= totalDays) {
      progressByDay.set(row.day, row);
    }
  }
  const quizByDay = new Map<number, (typeof params.quizAttempts)[number]>();
  for (const q of params.quizAttempts) {
    if (q.day >= 1 && q.day <= totalDays) {
      quizByDay.set(q.day, q);
    }
  }

  let completedCount = 0;
  let inProgressCount = 0;
  for (let d = 1; d <= totalDays; d++) {
    const p = progressByDay.get(d);
    const q = quizByDay.get(d);
    if (p?.status === "completed") {
      completedCount += 1;
    } else if (p || q) {
      inProgressCount += 1;
    }
  }

  const nextAvailableDay = computeMaxUnlockedDay(
    Array.from(progressByDay.values())
  );
  const daysRemaining = Math.max(0, totalDays - completedCount);
  const lockedCount = Math.max(0, totalDays - nextAvailableDay);
  const completionPct =
    totalDays > 0 ? Math.round((completedCount / totalDays) * 100) : 0;

  let latestActivity: StudentLatestActivity | null = null;
  let bestMs = -Infinity;

  for (const row of progressByDay.values()) {
    if (!row.updated_at) continue;
    const ms = new Date(row.updated_at).getTime();
    if (Number.isNaN(ms) || ms <= bestMs) continue;
    bestMs = ms;
    const title = params.titleByDay?.get(row.day) ?? `Day ${row.day}`;
    latestActivity = {
      day: row.day,
      title,
      activityType:
        (row.task_response?.trim().length ?? 0) > 0 ? "task" : "progress",
      timestamp: row.updated_at,
    };
  }

  for (const q of quizByDay.values()) {
    if (!q.submitted_at) continue;
    const ms = new Date(q.submitted_at).getTime();
    if (Number.isNaN(ms) || ms <= bestMs) continue;
    bestMs = ms;
    const title = params.titleByDay?.get(q.day) ?? `Day ${q.day}`;
    latestActivity = {
      day: q.day,
      title,
      activityType: "quiz",
      timestamp: q.submitted_at,
    };
  }

  return {
    totalDays,
    completedCount,
    inProgressCount,
    daysRemaining,
    nextAvailableDay,
    lockedCount,
    completionPct,
    latestActivity,
  };
}

export function computeMilestoneSummary<TWorld>(
  worldStats: Array<WorldMilestoneEntry<TWorld>>
): StudentMilestoneSummary<TWorld> {
  const earnedWorlds = worldStats.filter((w) => w.earned);
  const upcomingWorlds = worldStats.filter((w) => !w.earned);
  const inProgressUpcoming = upcomingWorlds.find((w) => w.completedCount > 0);
  const nextMilestoneWorld = inProgressUpcoming ?? upcomingWorlds[0] ?? null;

  return {
    earnedWorlds,
    upcomingWorlds,
    nextMilestoneWorld,
  };
}
