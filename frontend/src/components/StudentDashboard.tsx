"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Flame,
  FolderKanban,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  MessageCircle,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Target,
  Trophy,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import PortalGate from "@/components/PortalGate";
import ReportsPanel from "@/components/ReportsPanel";
import {
  QuizScoreTrendChart,
  WorldAnalyticsChart,
} from "@/components/StudentAnalyticsCharts";
import {
  computeMaxUnlockedDay,
  computeMilestoneSummary,
  computeStudentProgressOverview,
  isLegacyOrPartialCompletion,
  isQuizRequirementMet,
  isTaskRequirementMet,
} from "@/lib/progress-helpers";
import { computeStreakSummary } from "@/lib/streak";

export type DaySummaryItem = {
  day: number;
  title: string;
  kind: "lesson" | "boss" | "project";
  week: number;
  world: string;
  xp: number;
  minutes: number;
  summary: string;
  businessBrief?: string;
  steps?: string;
  deliverable?: string;
  watchOut?: string;
};

const PROJECT_RUBRIC = [
  { category: "Correctness", points: 30, desc: "Accurate calculations, joins, and clean data" },
  { category: "Insight", points: 25, desc: "Clear patterns & actionable recommendations" },
  { category: "Clarity & visuals", points: 20, desc: "Readable layout, labels, and chart choices" },
  { category: "Process", points: 15, desc: "Documented cleaning steps & reproducible workflow" },
  { category: "Creativity", points: 10, desc: "Thoughtful presentation & practical framing" },
] as const;

function parseStepList(steps?: string): string[] {
  if (!steps) return [];
  return steps
    .split(/(?=\b\d+\.\s)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function SkeletonBlock({
  height = 14,
  width = "100%",
  radius = 8,
}: {
  height?: number;
  width?: string | number;
  radius?: number;
}) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        height,
        width,
        borderRadius: radius,
        background:
          "linear-gradient(90deg, #eceff6 25%, #f5f7fb 50%, #eceff6 75%)",
      }}
    />
  );
}

type ProgressRow = {
  day: number;
  status: string;
  task_response: string;
  xp_earned: number;
  practice_xp_earned: number;
  quiz_xp_earned: number;
  quiz_completed: boolean;
  updated_at?: string;
  review_status?: "pending" | "reviewed";
  mentor_feedback?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
};

type QuizAttemptRow = {
  day: number;
  attempt_number: number;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  xp_awarded: number;
  submitted_at: string;
};

type MentorNoteRow = {
  id: string;
  mentor_email: string;
  note: string;
  created_at: string;
};

type SessionUser = {
  name: string;
  email: string;
  role: string;
};

type TabKey = "Overview" | "Journey" | "Projects" | "Review" | "Portfolio";

const WORLDS = [
  {
    name: "Spreadsheet Village",
    range: "01–14",
    start: 1,
    end: 14,
    color: "#43a874",
    bg: "#e4f4e9",
    icon: "▦",
    blurb: "Build your data instincts, formulas, pivots, and spreadsheet dashboards.",
  },
  {
    name: "SQL Vault",
    range: "15–28",
    start: 15,
    end: 28,
    color: "#7358e8",
    bg: "#efebff",
    icon: "⌘",
    blurb: "Query relational databases with joins, CTEs, window functions, and cohorts.",
  },
  {
    name: "Python Jungle",
    range: "29–49",
    start: 29,
    end: 49,
    color: "#3b9b6a",
    bg: "#e9f7ee",
    icon: "⌁",
    blurb: "Automate cleaning, pandas transformations, EDA, and visual storytelling.",
  },
  {
    name: "Statistics Peaks",
    range: "50–63",
    start: 50,
    end: 63,
    color: "#d48a2c",
    bg: "#fff4e5",
    icon: "∑",
    blurb: "Master distributions, confidence intervals, hypothesis tests, and A/B experiments.",
  },
  {
    name: "Dashboard City",
    range: "64–77",
    start: 64,
    end: 77,
    color: "#4b8bc7",
    bg: "#eaf4ff",
    icon: "▥",
    blurb: "Model Star Schemas, KPI trees, funnels, RFM segments, and executive stories.",
  },
  {
    name: "Summit Observatory",
    range: "78–90",
    start: 78,
    end: 90,
    color: "#9f64d8",
    bg: "#f7edff",
    icon: "✦",
    blurb: "Predict with ML responsibly, build your capstone, and launch your career.",
  },
];

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

function firstNameOf(name: string) {
  return name.trim().split(/\s+/)[0] || "Learner";
}

function Stat({
  icon,
  label,
  value,
  foot,
  color,
  bg,
  loading = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  foot: string;
  color: string;
  bg: string;
  loading?: boolean;
}) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <div
          className="stat-icon"
          style={{ "--statcolor": color, "--statbg": bg } as React.CSSProperties}
        >
          {icon}
        </div>
      </div>
      <div className="stat-value">
        {loading ? <SkeletonBlock height={24} width={78} radius={8} /> : value}
      </div>
      <div className="stat-foot">
        {loading ? <SkeletonBlock height={11} width="82%" radius={6} /> : foot}
      </div>
    </div>
  );
}

export default function StudentDashboard({
  summaries,
}: {
  summaries: DaySummaryItem[];
}) {
  const [tab, setTab] = useState<TabKey>("Overview");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [progress, setProgress] = useState<ProgressRow[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRow[]>([]);
  const [mentorNotes, setMentorNotes] = useState<MentorNoteRow[]>([]);
  const [activityTimestamps, setActivityTimestamps] = useState<string[]>([]);
  const [expandedPortfolioDays, setExpandedPortfolioDays] = useState<
    Record<number, boolean>
  >({});
  const [expandedProjectDays, setExpandedProjectDays] = useState<
    Record<number, boolean>
  >({});
  const [showAllMentorNotes, setShowAllMentorNotes] = useState(false);
  const [copiedPortfolioDay, setCopiedPortfolioDay] = useState<number | null>(
    null
  );
  const [journeySearch, setJourneySearch] = useState("");
  const [journeyFilter, setJourneyFilter] = useState<
    "all" | "unlocked" | "in_progress" | "completed"
  >("all");
  const [reviewSearch, setReviewSearch] = useState("");
  const [reviewFilter, setReviewFilter] = useState<
    "all" | "needs_review" | "passed"
  >("all");
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("tab");
    const mapped: Record<string, TabKey> = {
      journey: "Journey",
      projects: "Projects",
      review: "Review",
      portfolio: "Portfolio",
    };
    if (param && mapped[param]) setTab(mapped[param]);
  }, []);

  const loadDashboardData = useCallback(async (isRetry = false) => {
    if (isRetry) {
      setRetrying(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const [sessionRes, progressRes] = await Promise.all([
        fetch("/api/auth/session?role=student", { cache: "no-store" }),
        fetch("/api/progress", { cache: "no-store" }),
      ]);

      if (sessionRes.ok) {
        const s = await sessionRes.json();
        if (s.user) setUser(s.user);
      }

      if (!progressRes.ok) {
        if (progressRes.status !== 401) {
          let errMsg = "Could not load your saved progress. Please retry.";
          try {
            const errData = await progressRes.json();
            if (errData?.error) errMsg = String(errData.error);
          } catch {}
          setLoadError(errMsg);
        }
        return;
      }

      const p = await progressRes.json();
      setProgress(p.progress || []);
      setQuizAttempts(p.quizAttempts || []);
      setMentorNotes(p.mentorNotes || []);
      setActivityTimestamps(p.activityTimestamps || []);
    } catch {
      setLoadError(
        "Unable to reach the learning server. Check your connection and retry."
      );
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData(false);
  }, [loadDashboardData]);

  function switchTab(next: TabKey) {
    setTab(next);
    const query =
      next === "Overview" ? "/" : `/?tab=${next.toLowerCase()}`;
    window.history.replaceState(null, "", query);
  }

  const progressByDay = useMemo(
    () => new Map(progress.map((p) => [p.day, p])),
    [progress]
  );
  const quizByDay = useMemo(
    () => new Map(quizAttempts.map((q) => [q.day, q])),
    [quizAttempts]
  );

  const titleByDay = useMemo(
    () =>
      new Map(
        summaries.map((d) => [d.day, d.title.replace("PROJECT: ", "")])
      ),
    [summaries]
  );

  const progressOverview = useMemo(
    () =>
      computeStudentProgressOverview({
        totalDays: summaries.length || 90,
        progress,
        quizAttempts,
        titleByDay,
      }),
    [summaries.length, progress, quizAttempts, titleByDay]
  );

  const completedDays = useMemo(
    () => progress.filter((p) => p.status === "completed"),
    [progress]
  );
  const inProgressCount = progressOverview.inProgressCount;
  const maxUnlockedDay = progressOverview.nextAvailableDay;

  const worldBadgeStats = useMemo(() => {
    return WORLDS.map((w) => {
      const worldDays = summaries.filter(
        (d) => d.day >= w.start && d.day <= w.end
      );
      const totalDays = worldDays.length;
      const completedCount = worldDays.filter(
        (d) => progressByDay.get(d.day)?.status === "completed"
      ).length;
      const daysRemaining = Math.max(0, totalDays - completedCount);
      const pct =
        totalDays > 0 ? Math.round((completedCount / totalDays) * 100) : 0;
      const earned = totalDays > 0 && completedCount === totalDays;
      return {
        world: w,
        totalDays,
        completedCount,
        daysRemaining,
        pct,
        earned,
      };
    });
  }, [summaries, progressByDay]);
  const milestoneSummary = useMemo(
    () => computeMilestoneSummary(worldBadgeStats),
    [worldBadgeStats]
  );
  const earnedWorldBadgesCount = milestoneSummary.earnedWorlds.length;

  const legacyCompletedDays = useMemo(() => {
    const set = new Set<number>();
    for (const d of summaries) {
      const row = progressByDay.get(d.day);
      const quiz = quizByDay.get(d.day);
      if (
        isLegacyOrPartialCompletion(
          d.day,
          d.kind,
          maxUnlockedDay,
          row,
          Boolean(quiz)
        )
      ) {
        set.add(d.day);
      }
    }
    return set;
  }, [summaries, progressByDay, quizByDay, maxUnlockedDay]);

  const totalXp = progress.reduce((sum, p) => sum + (p.xp_earned || 0), 0);

  const projectItems = useMemo(
    () => summaries.filter((d) => d.kind === "project"),
    [summaries]
  );
  const completedProjects = projectItems.filter(
    (p) => progressByDay.get(p.day)?.status === "completed"
  );
  const portfolioEntries = useMemo(() => {
    return projectItems
      .map((p) => {
        const row = progressByDay.get(p.day);
        const quiz = quizByDay.get(p.day);
        const responseText = row?.task_response?.trim() ?? "";
        return { project: p, row, quiz, responseText };
      })
      .filter(
        ({ row, responseText }) =>
          row?.status === "completed" || responseText.length > 0
      );
  }, [projectItems, progressByDay, quizByDay]);

  const togglePortfolioExpand = (day: number) => {
    setExpandedPortfolioDays((prev) => ({ ...prev, [day]: !prev[day] }));
  };

  const toggleProjectBriefExpand = (day: number) => {
    setExpandedProjectDays((prev) => ({ ...prev, [day]: !prev[day] }));
  };

  const copyPortfolioWork = async (day: number, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPortfolioDay(day);
      window.setTimeout(() => {
        setCopiedPortfolioDay((current) => (current === day ? null : current));
      }, 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const avgQuizPct = useMemo(() => {
    if (quizAttempts.length === 0) return null;
    const sum = quizAttempts.reduce((acc, q) => acc + q.percentage, 0);
    return Math.round(sum / quizAttempts.length);
  }, [quizAttempts]);

  const nextSummary = useMemo(() => {
    return summaries[maxUnlockedDay - 1] ?? summaries[0];
  }, [summaries, maxUnlockedDay]);

  const activeDayRequirements = useMemo(() => {
    const row = progressByDay.get(nextSummary.day);
    const quiz = quizByDay.get(nextSummary.day);
    const taskDone = isTaskRequirementMet(nextSummary.kind, row);
    const quizDone = isQuizRequirementMet(row, Boolean(quiz));
    const isCompleted = row?.status === "completed";
    return { row, quiz, taskDone, quizDone, isCompleted };
  }, [nextSummary, progressByDay, quizByDay]);

  const matchingJourneyDays = useMemo(() => {
    const q = journeySearch.trim().toLowerCase();
    return summaries.filter((d) => {
      const p = progressByDay.get(d.day);
      const quiz = quizByDay.get(d.day);
      const isDone = p?.status === "completed";
      const isInProgress = !isDone && (Boolean(p) || Boolean(quiz));
      if (journeyFilter === "unlocked" && d.day > maxUnlockedDay) return false;
      if (journeyFilter === "in_progress" && !isInProgress) return false;
      if (journeyFilter === "completed" && !isDone) {
        return false;
      }
      if (!q) return true;
      const cleanTitle = d.title.replace("PROJECT: ", "").toLowerCase();
      return (
        `day ${d.day}`.includes(q) ||
        String(d.day) === q ||
        cleanTitle.includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        d.world.toLowerCase().includes(q)
      );
    });
  }, [
    summaries,
    journeySearch,
    journeyFilter,
    maxUnlockedDay,
    progressByDay,
    quizByDay,
  ]);

  const filteredQuizAttempts = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    return quizAttempts
      .slice()
      .sort((a, b) => a.percentage - b.percentage || a.day - b.day)
      .filter((attempt) => {
        if (reviewFilter === "needs_review" && attempt.percentage >= 100) {
          return false;
        }
        if (reviewFilter === "passed" && !attempt.passed) return false;
        if (!q) return true;
        const info = summaries[attempt.day - 1];
        const title = info?.title.replace("PROJECT: ", "").toLowerCase() ?? "";
        const summary = info?.summary.toLowerCase() ?? "";
        const world = info?.world.toLowerCase() ?? "";
        return (
          `day ${attempt.day}`.includes(q) ||
          String(attempt.day) === q ||
          title.includes(q) ||
          summary.includes(q) ||
          world.includes(q)
        );
      });
  }, [quizAttempts, reviewSearch, reviewFilter, summaries]);

  const currentWeekDays = useMemo(
    () => summaries.filter((d) => d.week === nextSummary.week),
    [summaries, nextSummary.week]
  );

  const streak = useMemo(
    () => computeStreakSummary(activityTimestamps),
    [activityTimestamps]
  );

  const reviewDueCount = quizAttempts.filter((q) => q.percentage < 100).length;

  const handleLogout = async () => {
    await fetch("/api/auth/logout?role=student", { method: "POST" });
    location.href = "/student/login";
  };

  const navLinks: Array<{
    label: string;
    key: TabKey;
    icon: React.ComponentType<{ size?: number }>;
    badge?: number;
  }> = [
    { label: "Overview", key: "Overview", icon: LayoutDashboard },
    { label: "90-day journey", key: "Journey", icon: Compass },
    { label: "My projects", key: "Projects", icon: FolderKanban },
    {
      label: "Review & quizzes",
      key: "Review",
      icon: BookOpen,
      badge: reviewDueCount > 0 ? reviewDueCount : undefined,
    },
    { label: "My portfolio", key: "Portfolio", icon: Award },
  ];

  return (
    <PortalGate role="student">
      <div className="shell">
        <aside className="sidebar">
          <Link
            className="brand"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              switchTab("Overview");
            }}
          >
            <div className="brand-mark">E</div>
            <div>
              <div className="brand-name">E-Learning Platform</div>
              <div className="brand-sub">LEARN WITHOUT LIMITS</div>
            </div>
          </Link>

          <div className="side-label">Learning space</div>
          <nav className="nav-list">
            {navLinks.map(({ label, key, icon: Icon, badge }) => (
              <button
                key={key}
                type="button"
                onClick={() => switchTab(key)}
                className={`nav-link ${tab === key ? "active" : ""}`}
                style={{
                  background: tab === key ? "#393454" : "transparent",
                  border: 0,
                  width: "100%",
                  textAlign: "left",
                }}
              >
                <Icon />
                <span>{label}</span>
                {badge !== undefined && (
                  <span className="nav-pill">{badge}</span>
                )}
              </button>
            ))}
            <Link
              href="/profile?role=student"
              className="nav-link"
              style={{
                background: "transparent",
                border: 0,
                width: "100%",
                textAlign: "left",
              }}
            >
              <UserRound />
              <span>My profile</span>
            </Link>
          </nav>

          <div className="side-world">
            <div className="side-label">Your worlds</div>
            <div className="world-list">
              {WORLDS.map((w) => (
                <div className="world-row" key={w.name}>
                  <i
                    className="world-dot"
                    style={{ "--dot": w.color } as React.CSSProperties}
                  />
                  {w.name}
                </div>
              ))}
            </div>
          </div>

          <div className="profile-mini">
            <div className="avatar">
              {initialsFor(user?.name || "Student")}
            </div>
            <div className="profile-copy">
              <b>{user?.name || "Student"}</b>
              <span>{user?.email || "Student account"}</span>
            </div>
            <button
              type="button"
              className="profile-more"
              title="Log out"
              aria-label="Log out"
              style={{ background: "transparent", border: 0 }}
              onClick={handleLogout}
            >
              <LogOut size={16} />
            </button>
          </div>
        </aside>

        <main className="main">
          <header className="topbar">
            <div className="crumb">
              Learning space{" "}
              <span style={{ padding: "0 7px", color: "#c1c7d1" }}>/</span>
              <b>{tab}</b>
            </div>
            <div className="top-actions">
              <div
                className="streak-pill"
                title={`Best streak: ${streak.bestStreak} day${streak.bestStreak === 1 ? "" : "s"} · ${streak.totalActiveDays} active day${streak.totalActiveDays === 1 ? "" : "s"} total`}
              >
                <Flame size={13} /> {streak.currentStreak} day streak
              </div>
              <div className="xp-pill">
                <Zap size={13} /> {totalXp.toLocaleString()} XP
              </div>
              <Link
                href="/profile?role=student"
                className="icon-button"
                title="Your profile"
                aria-label="Your profile"
              >
                <UserRound size={15} />
              </Link>
              <button
                type="button"
                className="icon-button mobile-logout-btn"
                title="Log out"
                aria-label="Log out"
                onClick={handleLogout}
              >
                <LogOut size={15} />
              </button>
            </div>
          </header>

          <div className="content">
            {loadError && (
              <div
                role="alert"
                style={{
                  marginBottom: 18,
                  padding: "12px 16px",
                  borderRadius: 14,
                  background: "#fff2f0",
                  border: "1px solid #f4c6c0",
                  color: "#8f3229",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  <AlertCircle size={16} />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadDashboardData(true)}
                  disabled={retrying}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "7px 12px",
                    borderRadius: 9,
                    border: "1px solid #e3a7a0",
                    background: "#fff",
                    color: "#8f3229",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: retrying ? "not-allowed" : "pointer",
                    opacity: retrying ? 0.65 : 1,
                  }}
                >
                  <RefreshCw size={12} />
                  {retrying ? "Retrying..." : "Retry"}
                </button>
              </div>
            )}
            {tab === "Overview" && (
              <>
                <div className="welcome-row">
                  <div>
                    <div className="eyebrow">YOUR LEARNING SPACE</div>
                    <h1>
                      Welcome back
                      {user?.name ? `, ${firstNameOf(user.name)}` : ""}.
                    </h1>
                    <p>
                      Read detailed lessons with simple worked examples, then
                      test yourself with 5 auto-scored questions per session.
                    </p>
                  </div>
                  <Link href="/courses" className="date-chip">
                    Explore courses{" "}
                    <ArrowRight
                      size={12}
                      style={{ verticalAlign: "-2px" }}
                    />
                  </Link>
                </div>

                {/* Next Lesson Hero + Active Streak & Weekly Consistency */}
                <div className="hero-grid" style={{ marginBottom: 18 }}>
                  <div
                    className="hero-card"
                    style={{ minHeight: 224 }}
                  >
                    <div className="hero-copy">
                      <div className="hero-tag">
                        <Sparkles size={12} /> WEEK {nextSummary.week} ·{" "}
                        {nextSummary.world.toUpperCase()}
                      </div>
                      <h2>
                        Day {nextSummary.day}:{" "}
                        {nextSummary.title.replace("PROJECT: ", "")}
                      </h2>
                      <p style={{ maxWidth: 480 }}>{nextSummary.summary}</p>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 7,
                          marginBottom: 14,
                        }}
                      >
                        {nextSummary.kind !== "boss" ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "4px 10px",
                              borderRadius: 99,
                              fontSize: 10.5,
                              fontWeight: 700,
                              background: activeDayRequirements.taskDone
                                ? "rgba(67,168,116,0.18)"
                                : "rgba(255,255,255,0.78)",
                              color: activeDayRequirements.taskDone
                                ? "#1f6a45"
                                : "#635a39",
                              border: "1px solid rgba(43,37,69,0.08)",
                            }}
                          >
                            {activeDayRequirements.taskDone
                              ? "Task ✓"
                              : "Task Pending"}
                          </span>
                        ) : (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "4px 10px",
                              borderRadius: 99,
                              fontSize: 10.5,
                              fontWeight: 700,
                              background: "rgba(255,255,255,0.78)",
                              color: "#3d554c",
                              border: "1px solid rgba(43,37,69,0.08)",
                            }}
                          >
                            Boss Assessment
                          </span>
                        )}
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "4px 10px",
                            borderRadius: 99,
                            fontSize: 10.5,
                            fontWeight: 700,
                            background: activeDayRequirements.quizDone
                              ? "rgba(67,168,116,0.18)"
                              : "rgba(255,255,255,0.78)",
                            color: activeDayRequirements.quizDone
                              ? "#1f6a45"
                              : "#635a39",
                            border: "1px solid rgba(43,37,69,0.08)",
                          }}
                        >
                          {activeDayRequirements.quizDone
                            ? `Quiz ✓${
                                activeDayRequirements.quiz
                                  ? ` (${activeDayRequirements.quiz.percentage}%)`
                                  : ""
                              }`
                            : "Quiz Pending"}
                        </span>
                        {nextSummary.day < 90 &&
                          !activeDayRequirements.isCompleted && (
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: "#3d6154",
                              }}
                            >
                              {!activeDayRequirements.taskDone &&
                              !activeDayRequirements.quizDone
                                ? `Complete both to unlock Day ${nextSummary.day + 1}`
                                : !activeDayRequirements.taskDone
                                ? `Submit task to unlock Day ${nextSummary.day + 1}`
                                : `Pass quiz to unlock Day ${nextSummary.day + 1}`}
                            </span>
                          )}
                      </div>
                      <div
                        style={{ display: "flex", gap: 10, flexWrap: "wrap" }}
                      >
                        <Link
                          href={`/day/${nextSummary.day}`}
                          className="primary-btn"
                        >
                          {progress.length > 0
                            ? `Continue Day ${nextSummary.day}`
                            : "Start Day 1 Lesson"}{" "}
                          <ArrowRight size={14} />
                        </Link>
                        <button
                          type="button"
                          onClick={() => switchTab("Journey")}
                          style={{
                            border: "1px solid rgba(43,37,69,0.18)",
                            background: "rgba(255,255,255,0.75)",
                            color: "#2b2545",
                            padding: "10px 14px",
                            borderRadius: 12,
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          Browse all 90 sessions
                        </button>
                      </div>
                    </div>
                    <div className="hero-illustration" aria-hidden="true">
                      <div className="orb" />
                      <span className="spark s1">✦</span>
                      <span className="spark s2">✧</span>
                      <div className="bot">
                        <i className="bot-eye" />
                        <i className="bot-cheek" />
                        <i className="bot-smile" />
                        <i className="bot-base" />
                      </div>
                      <div className="plant" />
                    </div>
                  </div>

                  <aside
                    className="streak-card"
                    aria-label="Active learning streak and weekly consistency"
                  >
                    <div className="streak-top">
                      <span>ACTIVE LEARNING STREAK</span>
                      <Flame className="flame" size={18} />
                    </div>
                    <h3>
                      {loading ? (
                        <SkeletonBlock height={30} width={96} radius={8} />
                      ) : (
                        <>
                          {streak.currentStreak}{" "}
                          {streak.currentStreak === 1 ? "day" : "days"}
                        </>
                      )}
                    </h3>
                    <p>
                      {streak.activeToday
                        ? "Active today — your streak is locked in!"
                        : streak.currentStreak > 0
                        ? "Complete a task or quiz today to extend your streak."
                        : `Start Day ${nextSummary.day} today to build your streak.`}
                    </p>
                    <div
                      className="week-dots"
                      role="list"
                      aria-label="Monday to Sunday learning consistency"
                    >
                      {streak.weekDays.map((d) => (
                        <div
                          key={d.dateKey}
                          role="listitem"
                          title={`${d.dayName} (${d.dateKey}): ${
                            d.active ? "Active" : "No activity yet"
                          }`}
                          className={`week-day ${d.active ? "done" : ""} ${
                            d.isToday ? "today" : ""
                          }`}
                        >
                          {d.shortLabel}
                        </div>
                      ))}
                    </div>
                    <div className="streak-foot">
                      {streak.activeDaysThisWeek} of 7 days this week · Best:{" "}
                      {streak.bestStreak}d
                    </div>
                  </aside>
                </div>

                {/* Live KPI Stats */}
                <div className="stats-grid">
                  <Stat
                    icon={<Target />}
                    label="Lessons completed"
                    value={`${progressOverview.completedCount} / 90`}
                    foot={`${progressOverview.completionPct}% complete · ${progressOverview.daysRemaining} remaining · ${inProgressCount} in progress`}
                    color="#7358e8"
                    bg="#f0edff"
                    loading={loading}
                  />
                  <Stat
                    icon={<Zap />}
                    label="Experience earned"
                    value={`${totalXp.toLocaleString()} XP`}
                    foot="Earned from practice & auto-scored quizzes"
                    color="#e69b37"
                    bg="#fff5e5"
                    loading={loading}
                  />
                  <Stat
                    icon={<Trophy />}
                    label="Quiz average"
                    value={avgQuizPct !== null ? `${avgQuizPct}%` : "—"}
                    foot={
                      quizAttempts.length > 0
                        ? `Across ${quizAttempts.length} scored session${quizAttempts.length === 1 ? "" : "s"}`
                        : "Take a 5-question quiz in any day"
                    }
                    color="#42a777"
                    bg="#eaf8f0"
                    loading={loading}
                  />
                  <Stat
                    icon={<Award />}
                    label="Portfolio projects"
                    value={`${completedProjects.length} / ${projectItems.length}`}
                    foot="Weekly hands-on projects"
                    color="#5594cf"
                    bg="#edf6ff"
                    loading={loading}
                  />
                </div>

                {/* Course Progress Overview, Latest Activity & World Milestones */}
                <div className="journey-grid" style={{ marginTop: 18 }}>
                  <section
                    className="panel"
                    aria-label="Course progress overview"
                    style={{ minWidth: 0, display: "grid", gap: 11 }}
                  >
                    <div className="panel-title">
                      <h3>Overall 90-day progress</h3>
                      <span>
                        {loading
                          ? "LOADING..."
                          : `${progressOverview.completionPct}% COMPLETE`}
                      </span>
                    </div>
                    {loading ? (
                      <div style={{ display: "grid", gap: 9 }}>
                        <SkeletonBlock height={8} width="100%" radius={99} />
                        <SkeletonBlock height={14} width="72%" radius={6} />
                      </div>
                    ) : (
                      <>
                        <div
                          className="progress-track"
                          role="progressbar"
                          aria-valuenow={progressOverview.completionPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label="Overall 90-day course completion"
                        >
                          <div
                            className="progress-fill"
                            style={{
                              width: `${progressOverview.completionPct}%`,
                            }}
                          />
                        </div>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 8,
                            fontSize: 11,
                            color: "#55637a",
                          }}
                        >
                          <span
                            style={{
                              padding: "3px 9px",
                              borderRadius: 99,
                              background: "#eaf8f0",
                              color: "#246644",
                              fontWeight: 700,
                            }}
                          >
                            {progressOverview.completedCount} completed
                          </span>
                          <span
                            style={{
                              padding: "3px 9px",
                              borderRadius: 99,
                              background: "#f0edff",
                              color: "#5f45d6",
                              fontWeight: 700,
                            }}
                          >
                            {progressOverview.inProgressCount} in progress
                          </span>
                          <span
                            style={{
                              padding: "3px 9px",
                              borderRadius: 99,
                              background: "#f3f5f9",
                              color: "#5e6b80",
                              fontWeight: 700,
                            }}
                          >
                            {progressOverview.daysRemaining} days remaining
                          </span>
                          <span
                            style={{
                              padding: "3px 9px",
                              borderRadius: 99,
                              background: "#f8f9fc",
                              color: "#7b879c",
                              fontWeight: 700,
                            }}
                          >
                            {progressOverview.lockedCount} locked
                          </span>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                            paddingTop: 6,
                            borderTop: "1px solid #f0f2f7",
                            fontSize: 11.5,
                            color: "#55637a",
                          }}
                        >
                          <div>
                            {progressOverview.latestActivity ? (
                              <>
                                Latest activity:{" "}
                                <b>
                                  Day {progressOverview.latestActivity.day} (
                                  {progressOverview.latestActivity.title})
                                </b>{" "}
                                ·{" "}
                                {progressOverview.latestActivity.activityType ===
                                "quiz"
                                  ? "Quiz scored"
                                  : "Task saved"}{" "}
                                on{" "}
                                {new Date(
                                  progressOverview.latestActivity.timestamp
                                ).toLocaleDateString(undefined, {
                                  month: "short",
                                  day: "numeric",
                                })}
                              </>
                            ) : (
                              <>
                                Ready to begin: <b>Day 1</b> is unlocked and
                                waiting.
                              </>
                            )}
                          </div>
                          <Link
                            href={`/day/${
                              progressOverview.latestActivity &&
                              progressOverview.latestActivity.day <=
                                maxUnlockedDay
                                ? progressOverview.latestActivity.day
                                : nextSummary.day
                            }`}
                            className="text-link"
                          >
                            {progressOverview.completedCount >= 90
                              ? "Review Day 90"
                              : `Continue Day ${nextSummary.day}`}{" "}
                            <ArrowRight size={12} />
                          </Link>
                        </div>
                      </>
                    )}
                  </section>

                  <section
                    className="panel"
                    aria-label="Learning milestones"
                    style={{ minWidth: 0, display: "grid", gap: 11 }}
                  >
                    <div className="panel-title">
                      <h3>World milestones</h3>
                      <button
                        type="button"
                        className="text-link"
                        style={{
                          border: 0,
                          background: "transparent",
                          padding: 0,
                        }}
                        onClick={() => switchTab("Portfolio")}
                      >
                        All {worldBadgeStats.length} badges{" "}
                        <ArrowRight size={12} />
                      </button>
                    </div>
                    {loading ? (
                      <div style={{ display: "grid", gap: 9 }}>
                        <SkeletonBlock height={16} width="80%" radius={6} />
                        <SkeletonBlock height={8} width="100%" radius={99} />
                      </div>
                    ) : (
                      <>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 6,
                            fontSize: 11,
                          }}
                        >
                          {milestoneSummary.earnedWorlds.length > 0 ? (
                            milestoneSummary.earnedWorlds.map((m) => (
                              <span
                                key={m.world.name}
                                style={{
                                  padding: "4px 9px",
                                  borderRadius: 99,
                                  background: m.world.bg,
                                  color: "#1f5e3d",
                                  border: `1px solid ${m.world.color}`,
                                  fontWeight: 700,
                                }}
                              >
                                {m.world.icon} {m.world.name} ✓
                              </span>
                            ))
                          ) : (
                            <span style={{ color: "#6c7890", fontSize: 11.5 }}>
                              No world badges earned yet — complete Days 01–14
                              to unlock your first badge.
                            </span>
                          )}
                        </div>
                        {milestoneSummary.nextMilestoneWorld ? (
                          <div
                            style={{
                              padding: "10px 12px",
                              borderRadius: 12,
                              background: "#f8f9fc",
                              border: "1px solid #e7ebf4",
                              display: "grid",
                              gap: 6,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: 8,
                                fontSize: 11.5,
                              }}
                            >
                              <b>
                                Next milestone:{" "}
                                {milestoneSummary.nextMilestoneWorld.world.name}
                              </b>
                              <span style={{ color: "#5f45d6", fontWeight: 700 }}>
                                {
                                  milestoneSummary.nextMilestoneWorld
                                    .completedCount
                                }
                                /{milestoneSummary.nextMilestoneWorld.totalDays}{" "}
                                days (
                                {
                                  milestoneSummary.nextMilestoneWorld
                                    .daysRemaining
                                }{" "}
                                left)
                              </span>
                            </div>
                            <div
                              className="progress-track"
                              style={{ height: 5 }}
                            >
                              <div
                                className="progress-fill"
                                style={{
                                  width: `${milestoneSummary.nextMilestoneWorld.pct}%`,
                                  background:
                                    milestoneSummary.nextMilestoneWorld.world
                                      .color,
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div
                            style={{
                              padding: "9px 12px",
                              borderRadius: 12,
                              background: "#eaf8f0",
                              color: "#246644",
                              fontSize: 11.5,
                              fontWeight: 700,
                            }}
                          >
                            All 6 world completion badges earned!
                          </div>
                        )}
                      </>
                    )}
                  </section>
                </div>

                {/* Week Strip + Recent Quizzes & Mentor Notes */}
                <div className="lower-grid">
                  <section className="panel">
                    <div className="panel-title">
                      <h3>
                        Week {nextSummary.week} · {nextSummary.world}
                      </h3>
                      <button
                        type="button"
                        className="text-link"
                        style={{
                          border: 0,
                          background: "transparent",
                          padding: 0,
                        }}
                        onClick={() => switchTab("Journey")}
                      >
                        Full 90-day map <ArrowRight size={12} />
                      </button>
                    </div>

                    <div className="week-progress">
                      <div className="progress-heading">
                        <b>This week&apos;s sessions</b>
                        <span>
                          {
                            currentWeekDays.filter(
                              (d) =>
                                progressByDay.get(d.day)?.status === "completed"
                            ).length
                          }{" "}
                          of {currentWeekDays.length} completed
                        </span>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.round(
                              (currentWeekDays.filter(
                                (d) =>
                                  progressByDay.get(d.day)?.status ===
                                  "completed"
                              ).length /
                                Math.max(1, currentWeekDays.length)) *
                                100
                            )}%`,
                          }}
                        />
                      </div>

                      <div className="week-days">
                        {currentWeekDays.map((d) => {
                          const p = progressByDay.get(d.day);
                          const isDone = p?.status === "completed";
                          const isCurr = d.day === nextSummary.day;
                          const isLocked = d.day > maxUnlockedDay;
                          const isSpecial =
                            d.kind === "project" || d.kind === "boss";
                          if (isLocked) {
                            return (
                              <span
                                key={d.day}
                                className="day-node"
                                style={{
                                  opacity: 0.55,
                                  cursor: "not-allowed",
                                }}
                                title={`Locked · Complete Day ${d.day - 1} to unlock`}
                              >
                                <LockKeyhole size={11} />
                                <b>{d.day}</b>
                              </span>
                            );
                          }
                          return (
                            <Link
                              key={d.day}
                              href={`/day/${d.day}`}
                              className={`day-node ${
                                isDone
                                  ? "complete"
                                  : isCurr
                                  ? "current"
                                  : isSpecial
                                  ? "project"
                                  : ""
                              }`}
                              title={`Day ${d.day}: ${d.title}`}
                            >
                              <span>
                                {d.kind === "boss"
                                  ? "Boss"
                                  : d.kind === "project"
                                  ? "Proj"
                                  : "Day"}
                              </span>
                              <b>{d.day}</b>
                            </Link>
                          );
                        })}
                      </div>
                    </div>

                    <div style={{ marginTop: 18 }}>
                      {currentWeekDays.map((d) => {
                        const q = quizByDay.get(d.day);
                        const p = progressByDay.get(d.day);
                        const isLocked = d.day > maxUnlockedDay;
                        if (isLocked) {
                          return (
                            <div
                              key={d.day}
                              className="task-row"
                              style={{
                                alignItems: "center",
                                opacity: 0.62,
                                cursor: "not-allowed",
                              }}
                            >
                              <div
                                className="task-check"
                                style={{
                                  background: "#f2f4f8",
                                  color: "#8b96a8",
                                }}
                              >
                                <LockKeyhole size={11} />
                              </div>
                              <div className="task-copy">
                                <b>
                                  Day {d.day}: {d.title.replace("PROJECT: ", "")}
                                </b>
                                <span>
                                  Locked · Complete Day {d.day - 1} (task &amp;
                                  quiz) to unlock
                                </span>
                              </div>
                              <span className="task-time">Locked</span>
                            </div>
                          );
                        }
                        return (
                          <Link
                            key={d.day}
                            href={`/day/${d.day}`}
                            className="task-row"
                            style={{ alignItems: "center" }}
                          >
                            <div
                              className={`task-check ${
                                p?.status === "completed" ? "checked" : ""
                              }`}
                            >
                              {p?.status === "completed" && <Check />}
                            </div>
                            <div className="task-copy">
                              <b>
                                Day {d.day}: {d.title.replace("PROJECT: ", "")}
                              </b>
                              <span>
                                {q
                                  ? `Quiz scored: ${q.score}/${q.total} (${q.percentage}%) · `
                                  : "5-question quiz ready · "}
                                {d.minutes} min · +{d.xp} XP
                              </span>
                            </div>
                            {legacyCompletedDays.has(d.day) && (
                              <span
                                title="Marked completed in an earlier build without full task/quiz requirements"
                                style={{
                                  padding: "3px 8px",
                                  borderRadius: 99,
                                  background: "#fff4e5",
                                  color: "#b7701d",
                                  fontSize: 9.5,
                                  fontWeight: 700,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                Legacy / partial
                              </span>
                            )}
                            <span className="task-time">
                              {p?.status === "completed"
                                ? "Completed ✓"
                                : p || q
                                ? "In progress"
                                : d.day === maxUnlockedDay
                                ? "Next up"
                                : "Open"}{" "}
                              <ArrowRight size={10} />
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </section>

                  <section>
                    <div className="panel">
                      <div className="panel-title">
                        <h3>Recent quiz scores</h3>
                        <span>AUTO-GRADED</span>
                      </div>
                      {loading ? (
                        <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                          {[1, 2, 3].map((idx) => (
                            <div
                              key={idx}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                                padding: "8px 0",
                              }}
                            >
                              <SkeletonBlock height={31} width={31} radius={10} />
                              <div style={{ flex: 1, display: "grid", gap: 6 }}>
                                <SkeletonBlock height={12} width="68%" radius={6} />
                                <SkeletonBlock height={10} width="45%" radius={5} />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : quizAttempts.length === 0 ? (
                        <p
                          style={{
                            fontSize: 12,
                            color: "#78859a",
                            lineHeight: 1.65,
                            marginTop: 12,
                          }}
                        >
                          No quizzes submitted yet. Open any day session, read
                          the detailed lesson and simple example, and answer your
                          5 personalized questions to see instant scores here.
                        </p>
                      ) : (
                        <div style={{ marginTop: 10 }}>
                          {quizAttempts
                            .slice()
                            .sort(
                              (a, b) =>
                                new Date(b.submitted_at).getTime() -
                                new Date(a.submitted_at).getTime()
                            )
                            .slice(0, 5)
                            .map((q) => {
                              const info = summaries[q.day - 1];
                              return (
                                <Link
                                  key={q.day}
                                  href={`/day/${q.day}`}
                                  className="task-row"
                                  style={{ alignItems: "center" }}
                                >
                                  <div
                                    className="stat-icon"
                                    style={
                                      {
                                        "--statcolor": q.passed
                                          ? "#2c8a56"
                                          : "#c97b24",
                                        "--statbg": q.passed
                                          ? "#eaf8f0"
                                          : "#fff4e5",
                                      } as React.CSSProperties
                                    }
                                  >
                                    <Trophy size={14} />
                                  </div>
                                  <div className="task-copy">
                                    <b>
                                      Day {q.day}:{" "}
                                      {info?.title.replace("PROJECT: ", "")}
                                    </b>
                                    <span>
                                      {q.score}/{q.total} correct (
                                      {q.percentage}%) · +{q.xp_awarded} XP
                                    </span>
                                  </div>
                                </Link>
                              );
                            })}
                        </div>
                      )}
                    </div>

                    <div className="mentor-card">
                      <div className="mentor-head">
                        <div className="mentor-avatar">
                          <MessageCircle size={15} />
                        </div>
                        <div>
                          <b>Mentor feedback</b>
                          <span>
                            {mentorNotes.length > 0
                              ? `${mentorNotes.length} note${
                                  mentorNotes.length === 1 ? "" : "s"
                                } from your mentor`
                              : "Notes from your mentor appear here"}
                          </span>
                        </div>
                      </div>
                      {loading ? (
                        <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                          <SkeletonBlock height={44} width="100%" radius={10} />
                          <SkeletonBlock height={44} width="100%" radius={10} />
                        </div>
                      ) : mentorNotes.length === 0 ? (
                        <p>
                          Keep completing daily lessons and quizzes—your mentor
                          can review your progress and leave encouragement or
                          hints here.
                        </p>
                      ) : (
                        <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                          {(showAllMentorNotes
                            ? mentorNotes
                            : mentorNotes.slice(0, 3)
                          ).map((m) => {
                            const noteDate = m.created_at
                              ? new Date(m.created_at)
                              : null;
                            const noteDateStr =
                              noteDate && !Number.isNaN(noteDate.getTime())
                                ? noteDate.toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                  })
                                : null;
                            return (
                              <div
                                key={m.id}
                                style={{
                                  background: "rgba(255,255,255,0.75)",
                                  borderRadius: 10,
                                  padding: "9px 11px",
                                  fontSize: 11.5,
                                  color: "#4e452f",
                                  lineHeight: 1.55,
                                }}
                              >
                                {m.note}
                                <div
                                  style={{
                                    fontSize: 9.5,
                                    color: "#8f8262",
                                    marginTop: 4,
                                  }}
                                >
                                  From {m.mentor_email}
                                  {noteDateStr ? ` · ${noteDateStr}` : ""}
                                </div>
                              </div>
                            );
                          })}
                          {mentorNotes.length > 3 && (
                            <button
                              type="button"
                              onClick={() =>
                                setShowAllMentorNotes((prev) => !prev)
                              }
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 5,
                                padding: "7px 10px",
                                borderRadius: 9,
                                border: "1px solid rgba(143,130,98,0.28)",
                                background: "rgba(255,255,255,0.65)",
                                color: "#68552f",
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: "pointer",
                              }}
                            >
                              {showAllMentorNotes ? (
                                <>
                                  <ChevronUp size={13} /> Show less
                                </>
                              ) : (
                                <>
                                  <ChevronDown size={13} /> View all{" "}
                                  {mentorNotes.length} notes
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                </div>

                {/* Progress & Quiz Analytics */}
                <div className="section-head">
                  <div>
                    <h2>Progress &amp; Quiz Analytics</h2>
                    <p>
                      Track your quiz score trend alongside completion, XP, and
                      quiz averages across all 6 worlds.
                    </p>
                  </div>
                </div>
                <div className="journey-grid">
                  <QuizScoreTrendChart
                    quizAttempts={quizAttempts}
                    summaries={summaries}
                  />
                  <WorldAnalyticsChart
                    worlds={WORLDS}
                    progress={progress}
                    quizAttempts={quizAttempts}
                  />
                </div>

                <ReportsPanel role="student" />
              </>
            )}

            {tab === "Journey" && (
              <>
                <div className="welcome-row">
                  <div>
                    <div className="eyebrow">YOUR 90-DAY CURRICULUM</div>
                    <h1>Every day has a full lesson &amp; quiz.</h1>
                    <p>
                      Day 1 starts unlocked. Complete each day&apos;s lesson,
                      practical task, and quiz in order to unlock the next
                      session.
                    </p>
                  </div>
                  <div className="date-chip">
                    Day {maxUnlockedDay} unlocked · {completedDays.length} done ·{" "}
                    {inProgressCount} in progress
                  </div>
                </div>

                <div
                  className="panel"
                  style={{
                    marginBottom: 16,
                    padding: "13px 16px",
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    justifyContent: "space-between",
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      flex: "1 1 260px",
                      minWidth: 200,
                    }}
                  >
                    <Search
                      size={14}
                      style={{
                        position: "absolute",
                        left: 11,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "#8692a6",
                      }}
                    />
                    <input
                      type="text"
                      value={journeySearch}
                      onChange={(e) => setJourneySearch(e.target.value)}
                      placeholder="Search 90 days by keyword or day (e.g. JOIN, IQR, Day 7)..."
                      aria-label="Search 90-day sessions"
                      style={{
                        width: "100%",
                        border: "1px solid var(--line)",
                        borderRadius: 10,
                        padding: "8px 30px 8px 32px",
                        fontSize: 12,
                        background: "#f9fafd",
                        color: "#27334a",
                        outline: "none",
                      }}
                    />
                    {journeySearch && (
                      <button
                        type="button"
                        onClick={() => setJourneySearch("")}
                        aria-label="Clear session search"
                        style={{
                          position: "absolute",
                          right: 8,
                          top: "50%",
                          transform: "translateY(-50%)",
                          border: 0,
                          background: "transparent",
                          color: "#7b879c",
                          cursor: "pointer",
                          padding: 2,
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {(
                      [
                        { key: "all", label: "All (90)" },
                        {
                          key: "unlocked",
                          label: `Unlocked (${maxUnlockedDay})`,
                        },
                        {
                          key: "in_progress",
                          label: `In progress (${inProgressCount})`,
                        },
                        {
                          key: "completed",
                          label: `Completed (${completedDays.length})`,
                        },
                      ] as const
                    ).map((opt) => {
                      const active = journeyFilter === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setJourneyFilter(opt.key)}
                          style={{
                            border: "1px solid var(--line)",
                            borderRadius: 9,
                            padding: "6px 11px",
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: "pointer",
                            background: active ? "#2b2545" : "#fff",
                            color: active ? "#fff" : "#5a667c",
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {legacyCompletedDays.size > 0 && (
                  <div
                    style={{
                      marginBottom: 14,
                      padding: "9px 13px",
                      borderRadius: 11,
                      background: "#fff8ec",
                      border: "1px solid #f4dfb9",
                      color: "#8c5917",
                      fontSize: 11,
                      lineHeight: 1.5,
                    }}
                  >
                    Note: {legacyCompletedDays.size} earlier record
                    {legacyCompletedDays.size === 1 ? " is" : "s are"} marked{" "}
                    <b>Legacy / partial</b> (saved without both task &amp; quiz,
                    or ahead of an incomplete prior day). Sequential unlock is
                    currently at Day {maxUnlockedDay}.
                  </div>
                )}

                {(journeySearch.trim().length > 0 ||
                  journeyFilter !== "all") && (
                  <div className="panel" style={{ marginBottom: 18 }}>
                    <div className="panel-title">
                      <h3>Matching sessions</h3>
                      <span>{matchingJourneyDays.length} FOUND</span>
                    </div>
                    {matchingJourneyDays.length === 0 ? (
                      <p
                        style={{
                          margin: "12px 0 0",
                          fontSize: 12,
                          color: "#77849a",
                        }}
                      >
                        No sessions match &ldquo;{journeySearch.trim()}&rdquo;.
                      </p>
                    ) : (
                      <div style={{ marginTop: 10 }}>
                        {matchingJourneyDays.map((d) => {
                          const p = progressByDay.get(d.day);
                          const isDone = p?.status === "completed";
                          const isLegacy = legacyCompletedDays.has(d.day);
                          const isLocked = d.day > maxUnlockedDay;
                          if (isLocked) {
                            return (
                              <div
                                key={d.day}
                                className="task-row"
                                style={{
                                  alignItems: "center",
                                  opacity: 0.68,
                                }}
                              >
                                <div
                                  className="task-check"
                                  style={{
                                    background: "#f2f4f8",
                                    color: "#8b96a8",
                                  }}
                                >
                                  <LockKeyhole size={11} />
                                </div>
                                <div className="task-copy">
                                  <b>
                                    Day {d.day}:{" "}
                                    {d.title.replace("PROJECT: ", "")}
                                  </b>
                                  <span>
                                    {d.world} · Complete Day {d.day - 1} to
                                    unlock
                                  </span>
                                </div>
                                {isLegacy && (
                                  <span
                                    style={{
                                      padding: "3px 8px",
                                      borderRadius: 99,
                                      background: "#fff4e5",
                                      color: "#b7701d",
                                      fontSize: 9.5,
                                      fontWeight: 700,
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    Legacy / partial
                                  </span>
                                )}
                                <span className="task-time">Locked</span>
                              </div>
                            );
                          }
                          return (
                            <Link
                              key={d.day}
                              href={`/day/${d.day}`}
                              className="task-row"
                              style={{ alignItems: "center" }}
                            >
                              <div
                                className={`task-check ${
                                  isDone ? "checked" : ""
                                }`}
                              >
                                {isDone && <Check />}
                              </div>
                              <div className="task-copy">
                                <b>
                                  Day {d.day}:{" "}
                                  {d.title.replace("PROJECT: ", "")}
                                </b>
                                <span>
                                  {d.world} · {d.summary}
                                </span>
                              </div>
                              {isLegacy && (
                                <span
                                  style={{
                                    padding: "3px 8px",
                                    borderRadius: 99,
                                    background: "#fff4e5",
                                    color: "#b7701d",
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  Legacy / partial
                                </span>
                              )}
                              <span className="task-time">
                                {isDone
                                  ? "Completed · Revise"
                                  : p || quizByDay.get(d.day)
                                  ? "In progress · Continue"
                                  : "Open"}{" "}
                                <ArrowRight size={10} />
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    marginBottom: 14,
                    fontSize: 11,
                    color: "#5f6c82",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="mini-day done" style={{ width: 18, height: 18 }}><Check size={10} /></span>
                    Completed ({completedDays.length})
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="mini-day active" style={{ width: 18, height: 18 }}>•</span>
                    In progress ({inProgressCount})
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="mini-day" style={{ width: 18, height: 18, background: "#7358e8", color: "#fff" }}>N</span>
                    Next available (Day {maxUnlockedDay})
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="mini-day" style={{ width: 18, height: 18, opacity: 0.55 }}><LockKeyhole size={9} /></span>
                    Locked ({progressOverview.lockedCount})
                  </span>
                </div>

                <div className="journey-grid">
                  {WORLDS.map((w) => {
                    const worldDays = summaries.filter(
                      (d) => d.day >= w.start && d.day <= w.end
                    );
                    const doneCount = worldDays.filter(
                      (d) => progressByDay.get(d.day)?.status === "completed"
                    ).length;

                    return (
                      <article className="journey-card" key={w.name}>
                        <div className="journey-card-top">
                          <div
                            className="world-icon"
                            style={
                              {
                                "--worldbg": w.bg,
                                "--worldcolor": w.color,
                              } as React.CSSProperties
                            }
                          >
                            {w.icon}
                          </div>
                          <div style={{ flex: 1 }}>
                            <h3>{w.name}</h3>
                            <span>
                              Days {w.range} · {doneCount} / {worldDays.length}{" "}
                              completed
                            </span>
                          </div>
                          {w.start > maxUnlockedDay && (
                            <LockKeyhole size={15} color="#a8b0bc" />
                          )}
                        </div>
                        <p>{w.blurb}</p>
                        <div
                          className="progress-track"
                          style={{ height: 5, marginBottom: 12 }}
                        >
                          <div
                            className="progress-fill"
                            style={{
                              width: `${Math.round(
                                (doneCount / worldDays.length) * 100
                              )}%`,
                              background: w.color,
                            }}
                          />
                        </div>
                        <div
                          className="days-strip"
                          style={{ flexWrap: "wrap" }}
                        >
                          {worldDays.map((d) => {
                            const p = progressByDay.get(d.day);
                            const q = quizByDay.get(d.day);
                            const isDone = p?.status === "completed";
                            const isLegacy = legacyCompletedDays.has(d.day);
                            const isLocked = d.day > maxUnlockedDay;
                            const isNext = d.day === maxUnlockedDay;
                            const hasQuizOrStart = Boolean(q) || Boolean(p);
                            if (isLocked) {
                              return (
                                <span
                                  key={d.day}
                                  title={
                                    isLegacy
                                      ? `Day ${d.day}: Legacy / partial completion (Complete Day ${d.day - 1} to unlock sequentially)`
                                      : `Locked · Complete Day ${d.day - 1} to unlock Day ${d.day}`
                                  }
                                  className="mini-day"
                                  style={{
                                    opacity: isLegacy ? 0.85 : 0.52,
                                    cursor: "not-allowed",
                                    gap: 2,
                                    background: isLegacy ? "#fff4e5" : undefined,
                                    color: isLegacy ? "#b7701d" : undefined,
                                    borderColor: isLegacy ? "#f1d7ae" : undefined,
                                  }}
                                >
                                  <LockKeyhole size={9} />
                                </span>
                              );
                            }
                            return (
                              <Link
                                key={d.day}
                                href={`/day/${d.day}`}
                                title={
                                  isLegacy
                                    ? `Day ${d.day}: ${d.title} (Legacy / partial)`
                                    : `Day ${d.day}: ${d.title}`
                                }
                                className={`mini-day ${
                                  isDone
                                    ? "done"
                                    : isNext || hasQuizOrStart
                                    ? "active"
                                    : ""
                                }`}
                                style={
                                  isNext && !isDone
                                    ? {
                                        background: "#7358e8",
                                        color: "#fff",
                                        fontWeight: 800,
                                      }
                                    : isLegacy
                                    ? {
                                        background: "#fff4e5",
                                        color: "#b7701d",
                                        borderColor: "#f1d7ae",
                                      }
                                    : undefined
                                }
                              >
                                {isDone ? <Check size={11} /> : d.day}
                              </Link>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {tab === "Projects" && (
              <>
                <div className="welcome-row">
                  <div>
                    <div className="eyebrow">PROJECT STUDIO</div>
                    <h1>Make your work visible.</h1>
                    <p>
                      Build one portfolio-ready project at the end of each
                      learning week.
                    </p>
                  </div>
                  <div className="date-chip">
                    {completedProjects.length} / {projectItems.length} completed
                  </div>
                </div>
                <div className="journey-grid">
                  {projectItems.map((p) => {
                    const row = progressByDay.get(p.day);
                    const done = row?.status === "completed";
                    const isLocked = p.day > maxUnlockedDay;
                    const isExpanded = Boolean(expandedProjectDays[p.day]);
                    const parsedSteps = parseStepList(p.steps);
                    return (
                      <article
                        className="journey-card"
                        key={p.day}
                        style={isLocked ? { opacity: 0.78 } : undefined}
                      >
                        <div className="journey-card-top">
                          <div className="world-icon">
                            {isLocked ? <LockKeyhole size={17} /> : <FolderKanban />}
                          </div>
                          <div style={{ flex: 1 }}>
                            <h3>{p.title.replace("PROJECT: ", "")}</h3>
                            <span>
                              Day {p.day} · Week {p.week} · {p.world}
                            </span>
                          </div>
                          <span
                            style={{
                              background: done
                                ? "#eaf8f0"
                                : isLocked
                                ? "#f2f4f8"
                                : "#fff5df",
                              padding: "5px 9px",
                              borderRadius: 30,
                              color: done
                                ? "#2b7e50"
                                : isLocked
                                ? "#7e8a9e"
                                : "#d28b34",
                              fontSize: 10,
                              fontWeight: 700,
                            }}
                          >
                            {done ? "Completed ✓" : isLocked ? "Locked" : `+${p.xp} XP`}
                          </span>
                        </div>
                        <p>{p.businessBrief || p.summary}</p>

                        {row && row.task_response?.trim() && (
                          <div
                            style={{
                              marginTop: 8,
                              padding: "9px 11px",
                              borderRadius: 10,
                              background:
                                row.review_status === "reviewed"
                                  ? "#eef8f2"
                                  : "#fff8ec",
                              border:
                                row.review_status === "reviewed"
                                  ? "1px solid #cbe9d6"
                                  : "1px solid #f4dfb9",
                              fontSize: 11.5,
                              lineHeight: 1.55,
                              color:
                                row.review_status === "reviewed"
                                  ? "#214e36"
                                  : "#8c5917",
                            }}
                          >
                            <div style={{ fontWeight: 700, marginBottom: row.mentor_feedback ? 3 : 0 }}>
                              {row.review_status === "reviewed"
                                ? "Submission reviewed ✓"
                                : "Submission pending mentor review"}
                            </div>
                            {row.mentor_feedback && (
                              <div style={{ whiteSpace: "pre-wrap" }}>
                                {row.mentor_feedback}
                              </div>
                            )}
                          </div>
                        )}

                        {isExpanded && (
                          <div
                            style={{
                              marginTop: 12,
                              marginBottom: 12,
                              padding: "13px 14px",
                              borderRadius: 13,
                              background: "#f8f9fd",
                              border: "1px solid #e2e7f2",
                              display: "grid",
                              gap: 11,
                            }}
                          >
                            {p.businessBrief && p.summary && (
                              <div>
                                <div
                                  className="eyebrow"
                                  style={{ color: "#5f45d6", marginBottom: 4 }}
                                >
                                  PROJECT OVERVIEW
                                </div>
                                <p
                                  style={{
                                    margin: 0,
                                    fontSize: 12,
                                    color: "#435166",
                                    lineHeight: 1.6,
                                  }}
                                >
                                  {p.summary}
                                </p>
                              </div>
                            )}

                            {parsedSteps.length > 0 && (
                              <div>
                                <div
                                  className="eyebrow"
                                  style={{ color: "#5f45d6", marginBottom: 5 }}
                                >
                                  MILESTONES &amp; BUILD STEPS
                                </div>
                                <ul
                                  style={{
                                    margin: 0,
                                    paddingLeft: 16,
                                    display: "grid",
                                    gap: 3,
                                    fontSize: 11.5,
                                    color: "#3f4c63",
                                    lineHeight: 1.55,
                                  }}
                                >
                                  {parsedSteps.map((st, idx) => (
                                    <li key={idx}>{st.replace(/^\d+\.\s*/, "")}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {p.deliverable && (
                              <div
                                style={{
                                  padding: "8px 10px",
                                  borderRadius: 9,
                                  background: "#eef8f2",
                                  border: "1px solid #cbe9d6",
                                  fontSize: 11.5,
                                  color: "#256644",
                                  lineHeight: 1.5,
                                }}
                              >
                                <b>Deliverable:</b> {p.deliverable}
                              </div>
                            )}

                            <div>
                              <div
                                className="eyebrow"
                                style={{ color: "#5f45d6", marginBottom: 6 }}
                              >
                                100-POINT GRADING RUBRIC ({p.xp} XP TOTAL)
                              </div>
                              <div
                                style={{
                                  display: "grid",
                                  gap: 5,
                                }}
                              >
                                {PROJECT_RUBRIC.map((r) => (
                                  <div
                                    key={r.category}
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 8,
                                      fontSize: 11,
                                      color: "#435166",
                                    }}
                                  >
                                    <span>
                                      <b>{r.category}</b> — {r.desc}
                                    </span>
                                    <span
                                      style={{
                                        fontWeight: 800,
                                        color: "#5f45d6",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {r.points} pts
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                            marginTop: 10,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => toggleProjectBriefExpand(p.day)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "6px 10px",
                              borderRadius: 9,
                              border: "1px solid var(--line)",
                              background: isExpanded ? "#f1edff" : "#fff",
                              color: isExpanded ? "#5f45d6" : "#4b5870",
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp size={12} /> Hide Brief &amp; Rubric
                              </>
                            ) : (
                              <>
                                <ChevronDown size={12} /> Brief &amp; Rubric
                              </>
                            )}
                          </button>

                          {isLocked ? (
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                color: "#8994a7",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                              }}
                            >
                              <LockKeyhole size={12} /> Complete Day {p.day - 1} to
                              unlock
                            </span>
                          ) : (
                            <Link className="text-link" href={`/day/${p.day}`}>
                              {done ? "Review project" : "Open project studio"}{" "}
                              <ArrowRight size={12} />
                            </Link>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {tab === "Review" && (
              <>
                <div className="welcome-row">
                  <div>
                    <div className="eyebrow">QUIZ SCORES &amp; REVISION</div>
                    <h1>Check your scores &amp; practice more.</h1>
                    <p>
                      Every session draws 5 personalized questions from its
                      20-question bank. Review missed topics or try a fresh 5
                      questions anytime.
                    </p>
                  </div>
                  <div className="date-chip">
                    {quizAttempts.length} quizzes taken
                  </div>
                </div>

                <div className="journey-grid" style={{ marginBottom: 18 }}>
                  <QuizScoreTrendChart
                    quizAttempts={quizAttempts}
                    summaries={summaries}
                  />
                  <WorldAnalyticsChart
                    worlds={WORLDS}
                    progress={progress}
                    quizAttempts={quizAttempts}
                  />
                </div>

                <div className="panel">
                  <div className="panel-title">
                    <h3>Your scored quizzes</h3>
                    <span>
                      {avgQuizPct !== null
                        ? `AVG SCORE: ${avgQuizPct}%`
                        : "NO ATTEMPTS YET"}
                    </span>
                  </div>

                  {quizAttempts.length === 0 ? (
                    <div style={{ marginTop: 14 }}>
                      <p style={{ fontSize: 12.5, color: "#68768c" }}>
                        You haven&apos;t submitted a quiz yet. Start with Day{" "}
                        {nextSummary.day} and test your knowledge!
                      </p>
                      <Link
                        href={`/day/${nextSummary.day}`}
                        className="primary-btn"
                        style={{ marginTop: 8 }}
                      >
                        Open Day {nextSummary.day} <ArrowRight size={14} />
                      </Link>
                    </div>
                  ) : (
                    <div style={{ marginTop: 12 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 8,
                          marginBottom: 12,
                          justifyContent: "space-between",
                        }}
                      >
                        <div
                          style={{
                            position: "relative",
                            flex: "1 1 240px",
                            minWidth: 180,
                          }}
                        >
                          <Search
                            size={13}
                            style={{
                              position: "absolute",
                              left: 10,
                              top: "50%",
                              transform: "translateY(-50%)",
                              color: "#8692a6",
                            }}
                          />
                          <input
                            type="text"
                            value={reviewSearch}
                            onChange={(e) => setReviewSearch(e.target.value)}
                            placeholder="Search scored sessions (e.g. JOIN, IQR, Day 3)..."
                            aria-label="Search scored quizzes"
                            style={{
                              width: "100%",
                              border: "1px solid var(--line)",
                              borderRadius: 10,
                              padding: "7px 28px 7px 30px",
                              fontSize: 12,
                              background: "#f9fafd",
                              color: "#27334a",
                              outline: "none",
                            }}
                          />
                          {reviewSearch && (
                            <button
                              type="button"
                              onClick={() => setReviewSearch("")}
                              aria-label="Clear quiz search"
                              style={{
                                position: "absolute",
                                right: 8,
                                top: "50%",
                                transform: "translateY(-50%)",
                                border: 0,
                                background: "transparent",
                                color: "#7b879c",
                                cursor: "pointer",
                                padding: 2,
                                display: "grid",
                                placeItems: "center",
                              }}
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {(
                            [
                              { key: "all", label: "All" },
                              { key: "needs_review", label: "Needs review" },
                              { key: "passed", label: "Passed" },
                            ] as const
                          ).map((opt) => {
                            const active = reviewFilter === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setReviewFilter(opt.key)}
                                style={{
                                  border: "1px solid var(--line)",
                                  borderRadius: 9,
                                  padding: "5px 10px",
                                  fontSize: 11,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                  background: active ? "#2b2545" : "#fff",
                                  color: active ? "#fff" : "#5a667c",
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {filteredQuizAttempts.length === 0 ? (
                        <p style={{ fontSize: 12, color: "#77849a" }}>
                          No scored quizzes match your search or filter.
                        </p>
                      ) : (
                        filteredQuizAttempts.map((q) => {
                          const info = summaries[q.day - 1];
                          const isLegacy = legacyCompletedDays.has(q.day);
                          return (
                            <Link
                              key={q.day}
                              href={`/day/${q.day}`}
                              className="task-row"
                              style={{ alignItems: "center" }}
                            >
                              <div
                                className="task-check"
                                style={{
                                  background: q.passed ? "#eaf8f0" : "#fff4e5",
                                  border: 0,
                                  color: q.passed ? "#2b7e50" : "#c7781c",
                                }}
                              >
                                <BookOpen size={12} />
                              </div>
                              <div className="task-copy">
                                <b>
                                  Day {q.day} ·{" "}
                                  {info?.title.replace("PROJECT: ", "")}
                                </b>
                                <span>
                                  Latest attempt #{q.attempt_number}: {q.score}/
                                  {q.total} ({q.percentage}%) · +
                                  {q.xp_awarded} XP
                                </span>
                              </div>
                              {isLegacy && (
                                <span
                                  style={{
                                    padding: "3px 8px",
                                    borderRadius: 99,
                                    background: "#fff4e5",
                                    color: "#b7701d",
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  Legacy / partial
                                </span>
                              )}
                              <span className="task-time">
                                {q.percentage < 100
                                  ? "Practice new 5 →"
                                  : "Review →"}
                              </span>
                            </Link>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === "Portfolio" && (
              <>
                <div className="welcome-row">
                  <div>
                    <div className="eyebrow">YOUR ANALYST PROFILE</div>
                    <h1>A story worth sharing.</h1>
                    <p>
                      Your portfolio grows automatically as you complete weekly
                      projects and scored assessments.
                    </p>
                  </div>
                  <div className="date-chip">
                    {completedProjects.length} projects completed
                  </div>
                </div>

                <div
                  className="hero-card"
                  style={{
                    minHeight: 170,
                    marginBottom: 17,
                    background: "#e9e4ff",
                  }}
                >
                  <div className="hero-copy" style={{ maxWidth: 580 }}>
                    <div className="hero-tag" style={{ color: "#604cbd" }}>
                      <Award size={12} /> Portfolio progress
                    </div>
                    <h2 style={{ fontSize: 23 }}>
                      {completedProjects.length === 0
                        ? "Your first project is waiting on Day 7."
                        : `${completedProjects.length} of ${projectItems.length} weekly projects completed!`}
                    </h2>
                    <p>
                      {completedProjects.length === 0
                        ? "Complete your Day 7 Personal Finance Dashboard to kick off your portfolio."
                        : "Keep submitting clean deliverables and passing weekly quizzes to build toward graduation."}
                    </p>
                    {(() => {
                      const nextProjDay =
                        projectItems.find(
                          (p) =>
                            progressByDay.get(p.day)?.status !== "completed"
                        )?.day ?? 7;
                      const unlockedTarget =
                        nextProjDay <= maxUnlockedDay
                          ? nextProjDay
                          : maxUnlockedDay;
                      return (
                        <Link
                          className="primary-btn"
                          href={`/day/${unlockedTarget}`}
                        >
                          {nextProjDay <= maxUnlockedDay
                            ? `Open Day ${nextProjDay} project`
                            : `Continue Day ${maxUnlockedDay} (unlocks Day ${nextProjDay} project)`}{" "}
                          <ArrowRight size={14} />
                        </Link>
                      );
                    })()}
                  </div>
                </div>

                <div className="stats-grid">
                  <Stat
                    icon={<FolderKanban />}
                    label="Projects completed"
                    value={`${completedProjects.length} / ${projectItems.length}`}
                    foot="First project unlocks at Day 7"
                    color="#7358e8"
                    bg="#f0edff"
                    loading={loading}
                  />
                  <Stat
                    icon={<Star />}
                    label="Quiz average"
                    value={avgQuizPct !== null ? `${avgQuizPct}%` : "—"}
                    foot={`${quizAttempts.length} scored sessions`}
                    color="#e69b37"
                    bg="#fff5e5"
                    loading={loading}
                  />
                  <Stat
                    icon={<Award />}
                    label="Total XP"
                    value={`${totalXp.toLocaleString()} XP`}
                    foot={`${completedDays.length} sessions completed`}
                    color="#42a777"
                    bg="#eaf8f0"
                    loading={loading}
                  />
                  <Stat
                    icon={<Trophy />}
                    label="Capstone status"
                    value={
                      progressByDay.get(90)?.status === "completed"
                        ? "Graduated"
                        : "In progress"
                    }
                    foot="Complete capstone & Day 90 exam"
                    color="#5594cf"
                    bg="#edf6ff"
                    loading={loading}
                  />
                </div>

                {/* Six World Completion Badges (strictly derived from real completion data) */}
                <div className="section-head">
                  <div>
                    <h2>World Completion Badges</h2>
                    <p>
                      Each badge unlocks automatically once every session in
                      that world is completed.
                    </p>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#6d7890",
                    }}
                  >
                    {loading
                      ? "Checking badges..."
                      : `${earnedWorldBadgesCount} / ${worldBadgeStats.length} earned`}
                  </span>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: 12,
                    marginBottom: 8,
                  }}
                >
                  {worldBadgeStats.map(
                    ({
                      world,
                      totalDays,
                      completedCount,
                      daysRemaining,
                      pct,
                      earned,
                    }) => (
                      <div
                        key={world.name}
                        className="panel"
                        style={{
                          padding: "14px 16px",
                          display: "grid",
                          gap: 10,
                          borderColor: earned ? world.color : undefined,
                          background: earned ? world.bg : undefined,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                          }}
                        >
                          <div
                            className="world-icon"
                            style={
                              {
                                "--worldbg": world.bg,
                                "--worldcolor": world.color,
                                opacity: earned || completedCount > 0 ? 1 : 0.65,
                              } as React.CSSProperties
                            }
                          >
                            {world.icon}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: 13,
                                fontWeight: 800,
                                color: "#27334a",
                              }}
                            >
                              {world.name}
                            </div>
                            <div
                              style={{
                                fontSize: 10.5,
                                color: "#6d7890",
                                marginTop: 2,
                              }}
                            >
                              Days {world.range} · {completedCount}/{totalDays}{" "}
                              days
                              {!earned ? ` · ${daysRemaining} left` : ""}
                            </div>
                          </div>
                          <span
                            style={{
                              padding: "4px 8px",
                              borderRadius: 99,
                              fontSize: 9.5,
                              fontWeight: 800,
                              whiteSpace: "nowrap",
                              background: earned ? "#fff" : "#f2f4f8",
                              color: earned ? "#247047" : "#6c778c",
                              border: earned
                                ? `1px solid ${world.color}`
                                : "none",
                            }}
                          >
                            {earned
                              ? "Earned ✓"
                              : completedCount > 0
                              ? `${pct}%`
                              : "Upcoming"}
                          </span>
                        </div>
                        <div
                          className="progress-track"
                          style={{ height: 5 }}
                          role="progressbar"
                          aria-valuenow={pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${world.name} completion`}
                        >
                          <div
                            className="progress-fill"
                            style={{
                              width: `${pct}%`,
                              background: world.color,
                            }}
                          />
                        </div>
                      </div>
                    )
                  )}
                </div>

                <div className="section-head">
                  <div>
                    <h2>Saved Portfolio Deliverables</h2>
                    <p>
                      Review, expand, and copy your submitted project write-ups
                      and quiz scores.
                    </p>
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#6d7890",
                    }}
                  >
                    {portfolioEntries.length} saved
                  </span>
                </div>

                {portfolioEntries.length === 0 ? (
                  <div
                    className="panel"
                    style={{
                      textAlign: "center",
                      padding: "28px 20px",
                    }}
                  >
                    <div
                      className="world-icon"
                      style={{ margin: "0 auto 10px" }}
                    >
                      <FolderKanban />
                    </div>
                    <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>
                      No saved project deliverables yet
                    </h3>
                    <p
                      style={{
                        margin: "0 auto",
                        maxWidth: 460,
                        fontSize: 12,
                        color: "#727e93",
                        lineHeight: 1.6,
                      }}
                    >
                      Once you submit your Day 7 Personal Finance Dashboard (or
                      any weekly project), your write-up, submission date, and
                      quiz score will appear here ready to review and copy.
                    </p>
                  </div>
                ) : (
                  <div className="journey-grid">
                    {portfolioEntries.map(
                      ({ project, row, quiz, responseText }) => {
                        const isDone = row?.status === "completed";
                        const isExpanded = Boolean(
                          expandedPortfolioDays[project.day]
                        );
                        const isCopied = copiedPortfolioDay === project.day;
                        const collapsedPreview = responseText.replace(
                          /\s+/g,
                          " "
                        );
                        const isLong = responseText.length > 220;
                        const displayBody = isExpanded
                          ? responseText
                          : isLong
                          ? `${collapsedPreview.slice(0, 220)}…`
                          : responseText;
                        const parsedDate = row?.updated_at
                          ? new Date(row.updated_at)
                          : null;
                        const dateLabel =
                          parsedDate && !Number.isNaN(parsedDate.getTime())
                            ? parsedDate.toLocaleDateString(undefined, {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })
                            : null;

                        return (
                          <article
                            className="journey-card"
                            key={project.day}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 12,
                            }}
                          >
                            <div className="journey-card-top">
                              <div className="world-icon">
                                <FolderKanban />
                              </div>
                              <div style={{ flex: 1 }}>
                                <h3>
                                  {project.title.replace("PROJECT: ", "")}
                                </h3>
                                <span>
                                  Day {project.day} · Week {project.week} ·{" "}
                                  {project.world}
                                </span>
                              </div>
                              <span
                                style={{
                                  background: legacyCompletedDays.has(
                                    project.day
                                  )
                                    ? "#fff4e5"
                                    : isDone
                                    ? "#eaf8f0"
                                    : "#fff5df",
                                  padding: "5px 9px",
                                  borderRadius: 30,
                                  color: legacyCompletedDays.has(project.day)
                                    ? "#b7701d"
                                    : isDone
                                    ? "#2b7e50"
                                    : "#d28b34",
                                  fontSize: 10,
                                  fontWeight: 700,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {legacyCompletedDays.has(project.day)
                                  ? "Legacy / partial"
                                  : isDone
                                  ? "Completed ✓"
                                  : "Saved draft"}
                              </span>
                            </div>

                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 6,
                              }}
                            >
                              {dateLabel && (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "4px 9px",
                                    borderRadius: 99,
                                    background: "#f3f5fa",
                                    color: "#5b677c",
                                    fontSize: 10,
                                    fontWeight: 700,
                                  }}
                                >
                                  <Calendar size={11} />
                                  {dateLabel}
                                </span>
                              )}
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "4px 9px",
                                  borderRadius: 99,
                                  background: quiz
                                    ? quiz.passed
                                      ? "#eaf8f0"
                                      : "#fff5df"
                                    : "#f3f5fa",
                                  color: quiz
                                    ? quiz.passed
                                      ? "#2b7e50"
                                      : "#c57f22"
                                    : "#6b768c",
                                  fontSize: 10,
                                  fontWeight: 700,
                                }}
                              >
                                <Star size={11} />
                                {quiz
                                  ? `Quiz ${quiz.score}/${quiz.total} (${quiz.percentage}%)`
                                  : "Quiz not scored"}
                              </span>
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "4px 9px",
                                  borderRadius: 99,
                                  background: "#f0edff",
                                  color: "#604cbd",
                                  fontSize: 10,
                                  fontWeight: 700,
                                }}
                              >
                                +{row?.xp_earned ?? 0} XP
                              </span>
                              {responseText && (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "4px 9px",
                                    borderRadius: 99,
                                    background:
                                      row?.review_status === "reviewed"
                                        ? "#eaf8f0"
                                        : "#fff4e5",
                                    color:
                                      row?.review_status === "reviewed"
                                        ? "#2b7e50"
                                        : "#b7701d",
                                    fontSize: 10,
                                    fontWeight: 700,
                                  }}
                                >
                                  {row?.review_status === "reviewed"
                                    ? "Reviewed ✓"
                                    : "Pending review"}
                                </span>
                              )}
                            </div>

                            <div
                              style={{
                                background: "#f8f9fc",
                                border: "1px solid var(--line)",
                                borderRadius: 12,
                                padding: "11px 13px",
                                fontSize: 12,
                                lineHeight: 1.6,
                                color: responseText ? "#354056" : "#8691a6",
                                whiteSpace: isExpanded ? "pre-wrap" : "normal",
                                wordBreak: "break-word",
                              }}
                            >
                              {displayBody ||
                                "Completed without a saved text submission."}
                            </div>

                            {row?.mentor_feedback && (
                              <div
                                style={{
                                  background:
                                    row.review_status === "reviewed"
                                      ? "#eef8f2"
                                      : "#fff8ec",
                                  border:
                                    row.review_status === "reviewed"
                                      ? "1px solid #cbe9d6"
                                      : "1px solid #f4dfb9",
                                  borderRadius: 12,
                                  padding: "10px 12px",
                                  fontSize: 11.5,
                                  lineHeight: 1.55,
                                  color:
                                    row.review_status === "reviewed"
                                      ? "#214e36"
                                      : "#8c5917",
                                  display: "grid",
                                  gap: 4,
                                }}
                              >
                                <div style={{ fontWeight: 700 }}>
                                  Mentor feedback
                                  {row.review_status === "pending"
                                    ? " (updated submission awaiting re-review)"
                                    : ""}
                                </div>
                                <div style={{ whiteSpace: "pre-wrap" }}>
                                  {row.mentor_feedback}
                                </div>
                                <div style={{ fontSize: 10, opacity: 0.85 }}>
                                  {row.reviewed_by || "Mentor"}
                                  {row.reviewed_at
                                    ? ` · ${new Date(
                                        row.reviewed_at
                                      ).toLocaleDateString(undefined, {
                                        month: "short",
                                        day: "numeric",
                                        year: "numeric",
                                      })}`
                                    : ""}
                                </div>
                              </div>
                            )}

                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                flexWrap: "wrap",
                                gap: 8,
                                marginTop: "auto",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 8,
                                }}
                              >
                                {responseText && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyPortfolioWork(
                                        project.day,
                                        responseText
                                      )
                                    }
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                      padding: "6px 10px",
                                      borderRadius: 9,
                                      border: "1px solid var(--line)",
                                      background: isCopied ? "#eaf8f0" : "#fff",
                                      color: isCopied ? "#2b7e50" : "#3a455c",
                                      fontSize: 11,
                                      fontWeight: 700,
                                      cursor: "pointer",
                                    }}
                                  >
                                    {isCopied ? (
                                      <>
                                        <Check size={12} /> Copied!
                                      </>
                                    ) : (
                                      <>
                                        <Copy size={12} /> Copy work
                                      </>
                                    )}
                                  </button>
                                )}
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      togglePortfolioExpand(project.day)
                                    }
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      padding: "6px 10px",
                                      borderRadius: 9,
                                      border: "1px solid transparent",
                                      background: "#f2f0ff",
                                      color: "#604cbd",
                                      fontSize: 11,
                                      fontWeight: 700,
                                      cursor: "pointer",
                                    }}
                                  >
                                    {isExpanded ? (
                                      <>
                                        <ChevronUp size={12} /> Show less
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown size={12} /> Read full
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                              <Link
                                className="text-link"
                                href={`/day/${project.day}`}
                              >
                                Open project <ArrowRight size={12} />
                              </Link>
                            </div>
                          </article>
                        );
                      }
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </PortalGate>
  );
}
