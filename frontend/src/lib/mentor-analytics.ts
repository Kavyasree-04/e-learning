import {
  CHECKIN_QUIZ_THRESHOLD,
  learnerNeedsCheckIn,
} from "@/lib/mentor-filters";

export type MentorAnalyticsLearner = {
  email: string;
  full_name: string;
  days_started: number;
  days_completed: number;
  xp: number;
  last_active_at: string;
  projects_submitted: number;
  tasks_submitted: number;
  quizzes_completed: number;
  avg_quiz_pct: number | null;
};

export type CohortAnalyticsSummary = {
  activeLearners: number;
  checkInLearners: number;
  cohortAvgQuizPct: number | null;
  learnersWithQuizzes: number;
  totalQuizzesCompleted: number;
  totalProjectsSubmitted: number;
  totalTasksSubmitted: number;
  totalDaysCompleted: number;
  avgCompletionPct: number;
  activeLast24h: number;
  activeLast7d: number;
};

export type LearnerComparisonPoint = {
  email: string;
  shortName: string;
  fullName: string;
  completionPct: number;
  daysCompleted: number;
  xp: number;
  avgQuizPct: number | null;
  avgQuizChartValue: number;
  quizzesCompleted: number;
  projectsSubmitted: number;
  tasksSubmitted: number;
};

export type CohortBucketPoint = {
  label: string;
  count: number;
  color: string;
  description: string;
};

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export function computeCohortAnalytics(
  learners: MentorAnalyticsLearner[],
  nowMs: number = Date.now()
): CohortAnalyticsSummary {
  const activeLearners = learners.length;
  if (activeLearners === 0) {
    return {
      activeLearners: 0,
      checkInLearners: 0,
      cohortAvgQuizPct: null,
      learnersWithQuizzes: 0,
      totalQuizzesCompleted: 0,
      totalProjectsSubmitted: 0,
      totalTasksSubmitted: 0,
      totalDaysCompleted: 0,
      avgCompletionPct: 0,
      activeLast24h: 0,
      activeLast7d: 0,
    };
  }

  let checkInLearners = 0;
  let totalQuizzesCompleted = 0;
  let totalProjectsSubmitted = 0;
  let totalTasksSubmitted = 0;
  let totalDaysCompleted = 0;
  let learnersWithQuizzes = 0;
  let weightedQuizPctSum = 0;
  let weightedQuizCount = 0;
  let activeLast24h = 0;
  let activeLast7d = 0;

  for (const l of learners) {
    if (learnerNeedsCheckIn(l, nowMs)) {
      checkInLearners += 1;
    }

    const qCount = l.quizzes_completed || 0;
    totalQuizzesCompleted += qCount;
    totalProjectsSubmitted += l.projects_submitted || 0;
    totalTasksSubmitted += l.tasks_submitted || 0;
    totalDaysCompleted += l.days_completed || 0;

    if (l.avg_quiz_pct !== null && qCount > 0) {
      learnersWithQuizzes += 1;
      weightedQuizPctSum += l.avg_quiz_pct * qCount;
      weightedQuizCount += qCount;
    }

    const lastMs = new Date(l.last_active_at).getTime();
    if (!Number.isNaN(lastMs)) {
      const ageMs = nowMs - lastMs;
      if (ageMs < MS_PER_DAY) activeLast24h += 1;
      if (ageMs < 7 * MS_PER_DAY) activeLast7d += 1;
    }
  }

  return {
    activeLearners,
    checkInLearners,
    cohortAvgQuizPct:
      weightedQuizCount > 0
        ? Math.round(weightedQuizPctSum / weightedQuizCount)
        : null,
    learnersWithQuizzes,
    totalQuizzesCompleted,
    totalProjectsSubmitted,
    totalTasksSubmitted,
    totalDaysCompleted,
    avgCompletionPct: Math.round(
      (totalDaysCompleted / (activeLearners * 90)) * 100
    ),
    activeLast24h,
    activeLast7d,
  };
}

export function buildLearnerComparisonData(
  learners: MentorAnalyticsLearner[],
  maxBars: number = 10
): LearnerComparisonPoint[] {
  const top = learners
    .slice()
    .sort(
      (a, b) =>
        b.xp - a.xp ||
        b.days_completed - a.days_completed ||
        a.full_name.localeCompare(b.full_name)
    )
    .slice(0, maxBars);

  const firstNames = top.map((l) => {
    const first = l.full_name.trim().split(/\s+/)[0];
    return first || l.email.split("@")[0];
  });

  const nameCounts = new Map<string, number>();
  for (const name of firstNames) {
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }

  return top.map((l, idx) => {
    const parts = l.full_name.trim().split(/\s+/).filter(Boolean);
    const base = firstNames[idx];
    const shortName =
      (nameCounts.get(base) ?? 0) > 1 && parts.length > 1
        ? `${base} ${parts[1][0].toUpperCase()}.`
        : base;

    return {
      email: l.email,
      shortName,
      fullName: l.full_name,
      completionPct: Math.min(100, Math.round((l.days_completed / 90) * 100)),
      daysCompleted: l.days_completed,
      xp: l.xp,
      avgQuizPct: l.avg_quiz_pct,
      avgQuizChartValue: l.avg_quiz_pct ?? 0,
      quizzesCompleted: l.quizzes_completed,
      projectsSubmitted: l.projects_submitted,
      tasksSubmitted: l.tasks_submitted,
    };
  });
}

export function buildCohortActivityBuckets(
  learners: MentorAnalyticsLearner[],
  nowMs: number = Date.now()
): CohortBucketPoint[] {
  let today = 0;
  let recent = 0;
  let checkInWindow = 0;
  let stale = 0;

  for (const l of learners) {
    const lastMs = new Date(l.last_active_at).getTime();
    if (Number.isNaN(lastMs)) continue;
    const ageMs = nowMs - lastMs;
    if (ageMs < MS_PER_DAY) today += 1;
    else if (ageMs < 3 * MS_PER_DAY) recent += 1;
    else if (ageMs < 7 * MS_PER_DAY) checkInWindow += 1;
    else stale += 1;
  }

  return [
    {
      label: "< 24h",
      count: today,
      color: "#42a777",
      description: "Active within the last 24 hours",
    },
    {
      label: "1–2d",
      count: recent,
      color: "#5594cf",
      description: "Active 1 to 2 days ago",
    },
    {
      label: "3–6d",
      count: checkInWindow,
      color: "#e69b37",
      description: "Inactive 3 to 6 days (check-in threshold)",
    },
    {
      label: "7+d",
      count: stale,
      color: "#d4657b",
      description: "Inactive 7 or more days",
    },
  ];
}

export function buildCohortQuizBuckets(
  learners: MentorAnalyticsLearner[]
): CohortBucketPoint[] {
  let strong = 0;
  let passing = 0;
  let belowThreshold = 0;
  let notStarted = 0;

  for (const l of learners) {
    if (l.avg_quiz_pct === null || l.quizzes_completed === 0) {
      notStarted += 1;
    } else if (l.avg_quiz_pct >= 85) {
      strong += 1;
    } else if (l.avg_quiz_pct >= CHECKIN_QUIZ_THRESHOLD) {
      passing += 1;
    } else {
      belowThreshold += 1;
    }
  }

  return [
    {
      label: "85–100%",
      count: strong,
      color: "#42a777",
      description: "Learners averaging 85% or higher",
    },
    {
      label: "70–84%",
      count: passing,
      color: "#7358e8",
      description: "Learners averaging 70%–84%",
    },
    {
      label: "< 70%",
      count: belowThreshold,
      color: "#e69b37",
      description: "Learners below 70% check-in threshold",
    },
    {
      label: "No quiz",
      count: notStarted,
      color: "#b8c2d3",
      description: "Learners with no quizzes scored yet",
    },
  ];
}
