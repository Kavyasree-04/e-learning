"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Activity,
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Clock3,
  FileText,
  Flame,
  LogOut,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  TrendingUp,
  UserRound,
  Users,
} from "lucide-react";
import PortalGate from "@/components/PortalGate";
import ReportsPanel from "@/components/ReportsPanel";
import {
  CohortEngagementDistributionChart,
  CohortLearnerPerformanceChart,
} from "@/components/MentorAnalyticsCharts";
import MentorSubmissionsPanel from "@/components/MentorSubmissionsPanel";
import MentorDevicesPanel from "@/components/MentorDevicesPanel";
import { computeCohortAnalytics } from "@/lib/mentor-analytics";
import {
  type MentorSubmissionRecord,
  type SubmissionOverviewStats,
} from "@/lib/mentor-submissions";
import {
  CHECKIN_QUIZ_THRESHOLD,
  INACTIVE_CHECKIN_DAYS,
  type LearnerFilterKey,
  filterLearners,
  learnerHasProjectSubmissions,
  learnerNeedsCheckIn,
} from "@/lib/mentor-filters";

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

type TaskSubmissionDetail = MentorSubmissionRecord;

type Learner = {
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
  recent_quizzes: QuizAttemptDetail[];
  submissions: TaskSubmissionDetail[];
};

type PendingStudent = {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  created_at: string;
};

type MentorNoteEntry = {
  id: string;
  learner_email: string;
  learner_name: string;
  mentor_email: string;
  note: string;
  created_at: string;
};

type SessionUser = {
  name: string;
  email: string;
  role: string;
};

function firstNameOf(name?: string | null): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first || "Mentor";
}

function initialsFor(name?: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

function timeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

function formatLastSeen(iso?: string | null): string {
  if (!iso) return "No activity recorded";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "No activity recorded";
  const diffMs = Date.now() - dt.getTime();
  if (diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return dt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatExactDateTime(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function MentorSkeletonBar({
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
        {loading ? (
          <MentorSkeletonBar height={24} width={76} radius={8} />
        ) : (
          value
        )}
      </div>
      <div className="stat-foot">
        {loading ? (
          <MentorSkeletonBar height={11} width="82%" radius={6} />
        ) : (
          foot
        )}
      </div>
    </div>
  );
}

export default function Mentor() {
  const [mentorUser, setMentorUser] = useState<SessionUser | null>(null);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [pending, setPending] = useState<PendingStudent[]>([]);
  const [submissions, setSubmissions] = useState<MentorSubmissionRecord[]>([]);
  const [submissionStats, setSubmissionStats] = useState<
    SubmissionOverviewStats | undefined
  >(undefined);
  const [mentorNotes, setMentorNotes] = useState<MentorNoteEntry[]>([]);
  const [query, setQuery] = useState("");
  const [learnerFilter, setLearnerFilter] = useState<LearnerFilterKey>("all");
  const [updated, setUpdated] = useState("Syncing...");
  const [expandedEmail, setExpandedEmail] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  // Loading, polling & error state
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [approvingIds, setApprovingIds] = useState<Record<string, boolean>>({});
  const [approvalNotice, setApprovalNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const loggingOutRef = useRef(false);

  // Mentor Note Composer state
  const [selectedLearnerEmail, setSelectedLearnerEmail] = useState("");
  const [note, setNote] = useState("");
  const [sendingNote, setSendingNote] = useState(false);
  const [noteSuccess, setNoteSuccess] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);

  const loadMentorData = useCallback(
    async (options?: { manual?: boolean; force?: boolean }) => {
      if (!options?.force && inFlightRef.current) {
        return inFlightRef.current;
      }
      if (options?.force && inFlightRef.current) {
        abortRef.current?.abort();
      }

      const controller = new AbortController();
      abortRef.current = controller;
      if (options?.manual) {
        setRetrying(true);
      }

      let task: Promise<void> | null = null;
      task = (async () => {
        try {
          const r = await fetch("/api/mentor", {
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await r.json().catch(() => ({}));
          if (!mountedRef.current || controller.signal.aborted) return;

          if (!r.ok) {
            if (r.status !== 401) {
              setFetchError(
                data?.error || "Could not load mentor cohort data."
              );
            }
            return;
          }

          const nextLearners: Learner[] = data.learners || [];
          setLearners(nextLearners);
          setPending(data.pending || []);
          setSubmissions(data.submissions || []);
          setSubmissionStats(data.submissionStats || undefined);
          setMentorNotes(data.mentorNotes || []);
          setFetchError(null);
          setUpdated(
            new Date(data.updatedAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })
          );
          setSelectedLearnerEmail((prev) => {
            if (prev && nextLearners.some((l) => l.email === prev)) return prev;
            return nextLearners[0]?.email ?? "";
          });
        } catch (err) {
          if (
            !mountedRef.current ||
            (err instanceof DOMException && err.name === "AbortError")
          ) {
            return;
          }
          setFetchError(
            "Unable to reach the mentor service. Existing records remain visible below."
          );
        } finally {
          if (inFlightRef.current === task) {
            inFlightRef.current = null;
          }
          if (mountedRef.current) {
            setLoading(false);
            setRetrying(false);
          }
        }
      })();

      inFlightRef.current = task;
      return task;
    },
    []
  );

  useEffect(() => {
    mountedRef.current = true;
    const sessionController = new AbortController();

    fetch("/api/auth/session?role=mentor", {
      cache: "no-store",
      signal: sessionController.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (mountedRef.current && s?.user) setMentorUser(s.user);
      })
      .catch(() => {});

    loadMentorData();
    const id = window.setInterval(() => {
      loadMentorData();
    }, 15000);

    return () => {
      mountedRef.current = false;
      window.clearInterval(id);
      sessionController.abort();
      abortRef.current?.abort();
    };
  }, [loadMentorData]);

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout?role=mentor", { method: "POST" });
    } catch {
      // Redirect even if network call fails so client does not appear stuck
    } finally {
      location.href = "/mentor/login";
    }
  }, []);

  const checkInLearners = useMemo(
    () => learners.filter((l) => learnerNeedsCheckIn(l)),
    [learners]
  );

  const checkInEmailSet = useMemo(
    () => new Set(checkInLearners.map((l) => l.email)),
    [checkInLearners]
  );

  const projectLearnersCount = useMemo(
    () => learners.filter((l) => learnerHasProjectSubmissions(l)).length,
    [learners]
  );

  const filtered = useMemo(
    () =>
      filterLearners(learners, {
        filter: learnerFilter,
        query,
      }),
    [learners, learnerFilter, query]
  );

  const cohortAnalytics = useMemo(
    () => computeCohortAnalytics(learners),
    [learners]
  );

  const totalProjectsSubmitted = cohortAnalytics.totalProjectsSubmitted;
  const totalTasksSubmitted = cohortAnalytics.totalTasksSubmitted;
  const avgCohortCompletion = cohortAnalytics.avgCompletionPct;

  const topLearner = useMemo(() => {
    if (learners.length === 0) return null;
    return learners
      .slice()
      .sort((a, b) => b.xp - a.xp || b.days_completed - a.days_completed)[0];
  }, [learners]);

  async function handleApproveStudent(student: PendingStudent) {
    if (approvingIds[student.id]) return;
    setApprovalNotice(null);
    setApprovingIds((prev) => ({ ...prev, [student.id]: true }));
    try {
      const r = await fetch("/api/mentor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          id: student.id,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setApprovalNotice({
          type: "error",
          text:
            data?.error ||
            `Could not approve ${student.full_name}. Please try again.`,
        });
        return;
      }
      setPending((list) => list.filter((x) => x.id !== student.id));
      setApprovalNotice({
        type: "success",
        text: `Approved ${student.full_name} (${student.email}). Their student account is now active.`,
      });
      await loadMentorData({ force: true });
    } catch {
      setApprovalNotice({
        type: "error",
        text: `Network error while approving ${student.full_name}. Please try again.`,
      });
    } finally {
      if (mountedRef.current) {
        setApprovingIds((prev) => {
          const next = { ...prev };
          delete next[student.id];
          return next;
        });
      }
    }
  }

  async function handleSendNote(e: React.FormEvent) {
    e.preventDefault();
    if (sendingNote) return;
    setNoteError(null);
    setNoteSuccess(null);

    const targetEmail = selectedLearnerEmail.trim().toLowerCase();
    const trimmed = note.trim();
    if (!targetEmail || !learners.some((l) => l.email === targetEmail)) {
      setNoteError(
        "Please choose a valid active student before sending feedback."
      );
      return;
    }
    if (!trimmed) {
      setNoteError("Please write a feedback note before sending.");
      return;
    }

    setSendingNote(true);
    try {
      const res = await fetch("/api/mentor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ learnerEmail: targetEmail, note: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNoteError(data?.error || "Could not send mentor note.");
        return;
      }
      setNote("");
      setNoteSuccess(
        `Feedback saved for ${data.note?.learner_name || targetEmail}.`
      );
      await loadMentorData({ force: true });
    } catch {
      setNoteError("Network error while saving mentor note. Please try again.");
    } finally {
      if (mountedRef.current) {
        setSendingNote(false);
      }
    }
  }

  function jumpToComposerFor(email: string) {
    setSelectedLearnerEmail(email);
    setNoteError(null);
    setNoteSuccess(null);
    document.getElementById("messages")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <PortalGate role="mentor">
      <div className="shell">
        <aside className="sidebar">
          <Link className="brand" href="/mentor">
            <div className="brand-mark">E</div>
            <div>
              <div className="brand-name">E-Learning Platform</div>
              <div className="brand-sub">mentor workspace</div>
            </div>
          </Link>
          <div className="side-label">MENTOR PORTAL</div>
          <nav className="nav-list">
            <Link className="nav-link active" href="/mentor">
              <Users />
              Cohort overview
            </Link>
            <Link className="nav-link" href="/mentor#learners">
              <Activity />
              Learner progress
            </Link>
            <Link className="nav-link" href="/mentor#messages">
              <MessageCircle />
              Mentor notes
              {mentorNotes.length > 0 && (
                <span className="nav-pill">{mentorNotes.length}</span>
              )}
            </Link>
            <Link className="nav-link" href="/mentor#analytics">
              <CalendarDays />
              Cohort analytics
            </Link>
            <Link className="nav-link" href="/profile?role=mentor">
              <UserRound />
              Profile
            </Link>
          </nav>

          <div className="side-world">
            <div className="side-label">YOUR COHORT</div>
            <div className="world-row">
              <i
                className="world-dot"
                style={{ "--dot": "#60c791" } as React.CSSProperties}
              />
              {learners.length} active student{learners.length === 1 ? "" : "s"}
            </div>
            <div className="world-row">
              <i
                className="world-dot"
                style={{ "--dot": "#a08ce8" } as React.CSSProperties}
              />
              {pending.length} pending request{pending.length === 1 ? "" : "s"}
            </div>
          </div>

          <div className="profile-mini">
            <div className="mentor-avatar">
              {initialsFor(mentorUser?.name || "Mentor")}
            </div>
            <div className="profile-copy">
              <b>{mentorUser?.name || "Mentor"}</b>
              <span>{mentorUser?.email || "Authenticated mentor"}</span>
            </div>
            <button
              type="button"
              className="profile-more"
              title={loggingOut ? "Signing out..." : "Sign out"}
              aria-label="Sign out"
              disabled={loggingOut}
              aria-busy={loggingOut}
              style={{
                background: "transparent",
                border: 0,
                opacity: loggingOut ? 0.6 : 1,
                cursor: loggingOut ? "not-allowed" : "pointer",
              }}
              onClick={handleLogout}
            >
              <LogOut size={16} />
            </button>
          </div>
        </aside>

        <main className="main">
          <header className="topbar">
            <div className="crumb">
              <Link href="/mentor">E-Learning Platform</Link>
              <span style={{ padding: "0 7px", color: "#c1c7d1" }}>/</span>
              <b>Mentor workspace</b>
            </div>
            <div className="top-actions">
              <div
                className="xp-pill"
                style={{ color: "#409469", background: "#effaf4" }}
              >
                <i className="online" /> Cohort synced · {updated}
              </div>
              <Link
                className="icon-button"
                href="/mentor#messages"
                aria-label="Mentor notes"
                title="Jump to mentor notes"
              >
                <Bell size={16} />
              </Link>
              <Link
                className="icon-button"
                href="/courses"
                aria-label="Course catalog (read-only)"
                title="View public course catalog (student dashboard requires student sign-in)"
              >
                <BookOpen size={15} />
              </Link>
              <Link
                className="icon-button"
                href="/profile?role=mentor"
                aria-label="Your profile"
                title="Your profile"
              >
                <UserRound size={15} />
              </Link>
              <button
                type="button"
                className="icon-button mobile-logout-btn"
                title={loggingOut ? "Signing out..." : "Sign out"}
                aria-label="Sign out"
                disabled={loggingOut}
                aria-busy={loggingOut}
                style={{
                  opacity: loggingOut ? 0.6 : 1,
                  cursor: loggingOut ? "not-allowed" : "pointer",
                }}
                onClick={handleLogout}
              >
                <LogOut size={15} />
              </button>
            </div>
          </header>

          <div className="content">
            {fetchError && (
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
                  <span>{fetchError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadMentorData({ manual: true, force: true })}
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

            <div className="welcome-row">
              <div>
                <div className="eyebrow">MENTOR WORKSPACE</div>
                <h1>
                  {timeGreeting()}, {firstNameOf(mentorUser?.name)}.
                </h1>
                <p>
                  {mentorUser?.email
                    ? `Signed in as ${mentorUser.email} · Monitor student progress, quiz averages, project write-ups, and send feedback.`
                    : "Live learner records, quiz attempts, and project deliverables appear here."}
                </p>
              </div>
              <Link href="/mentor#messages" className="date-chip">
                Send learner feedback{" "}
                <ArrowRight size={12} style={{ verticalAlign: "-2px" }} />
              </Link>
            </div>

            <div className="stats-grid">
              <Stat
                icon={<Users />}
                label="Learners in cohort"
                value={String(learners.length)}
                foot={
                  pending.length > 0
                    ? `${pending.length} pending approval`
                    : "Active registered students"
                }
                color="#7358e8"
                bg="#f0edff"
                loading={loading}
              />
              <Stat
                icon={<TrendingUp />}
                label="Course completion"
                value={`${avgCohortCompletion}%`}
                foot="Average across 90-day path"
                color="#42a777"
                bg="#eaf8f0"
                loading={loading}
              />
              <Stat
                icon={<MessageCircle />}
                label="Need a check-in"
                value={`${checkInLearners.length} ${
                  checkInLearners.length === 1 ? "learner" : "learners"
                }`}
                foot={
                  learners.length === 0
                    ? "No active learners yet"
                    : checkInLearners.length > 0
                    ? `Inactive ${INACTIVE_CHECKIN_DAYS}+ days or quiz avg < ${CHECKIN_QUIZ_THRESHOLD}%`
                    : "All active learners on track"
                }
                color="#e69b37"
                bg="#fff5e5"
                loading={loading}
              />
              <Stat
                icon={<ShieldCheck />}
                label="Projects to review"
                value={`${totalProjectsSubmitted} submitted`}
                foot={
                  totalProjectsSubmitted > 0 || totalTasksSubmitted > 0
                    ? `${totalTasksSubmitted} total task & project write-ups`
                    : "No project submissions yet"
                }
                color="#5594cf"
                bg="#edf6ff"
                loading={loading}
              />
            </div>

            <section
              id="analytics"
              aria-label="Cohort analytics"
              style={{ marginTop: 22, marginBottom: 18 }}
            >
              <div className="section-head" style={{ margin: "0 0 12px" }}>
                <div>
                  <h2>Cohort analytics</h2>
                  <p>
                    {loading
                      ? "Loading live database metrics..."
                      : learners.length === 0
                      ? "Real cohort performance charts and activity totals appear once students become active."
                      : `${cohortAnalytics.activeLast24h} active in last 24h · ${cohortAnalytics.activeLast7d} active in last 7 days · ${cohortAnalytics.totalDaysCompleted} lesson days completed`}
                  </p>
                </div>
                <span className="eyebrow" style={{ color: "#7358e8" }}>
                  LIVE DATABASE ANALYTICS
                </span>
              </div>

              {fetchError && learners.length === 0 && !loading ? (
                <div
                  role="alert"
                  className="panel"
                  style={{
                    background: "#fff2f0",
                    borderColor: "#f4c6c0",
                    color: "#8f3229",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    Could not load cohort analytics metrics right now.
                  </span>
                  <button
                    type="button"
                    onClick={() => loadMentorData({ manual: true, force: true })}
                    disabled={retrying}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "6px 11px",
                      borderRadius: 8,
                      border: "1px solid #e3a7a0",
                      background: "#fff",
                      color: "#8f3229",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: retrying ? "not-allowed" : "pointer",
                    }}
                  >
                    <RefreshCw size={11} />
                    {retrying ? "Retrying..." : "Retry"}
                  </button>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(150px, 1fr))",
                      gap: 10,
                    }}
                  >
                    {[
                      {
                        label: "Active learners",
                        value: String(cohortAnalytics.activeLearners),
                        foot: `${cohortAnalytics.activeLast7d} active in last 7d`,
                        color: "#7358e8",
                      },
                      {
                        label: "Need check-in",
                        value: String(cohortAnalytics.checkInLearners),
                        foot: `${INACTIVE_CHECKIN_DAYS}+ inactive days or <${CHECKIN_QUIZ_THRESHOLD}% quiz`,
                        color: "#e69b37",
                      },
                      {
                        label: "Average quiz score",
                        value:
                          cohortAnalytics.cohortAvgQuizPct !== null
                            ? `${cohortAnalytics.cohortAvgQuizPct}%`
                            : "—",
                        foot:
                          cohortAnalytics.learnersWithQuizzes > 0
                            ? `Across ${cohortAnalytics.learnersWithQuizzes} learner${
                                cohortAnalytics.learnersWithQuizzes === 1
                                  ? ""
                                  : "s"
                              }`
                            : "No scored quizzes yet",
                        color: "#42a777",
                      },
                      {
                        label: "Completed quizzes",
                        value: String(cohortAnalytics.totalQuizzesCompleted),
                        foot: "Distinct day quizzes scored",
                        color: "#5f45d6",
                      },
                      {
                        label: "Project submissions",
                        value: String(cohortAnalytics.totalProjectsSubmitted),
                        foot: "Weekly deliverables saved",
                        color: "#5594cf",
                      },
                      {
                        label: "Task submissions",
                        value: String(cohortAnalytics.totalTasksSubmitted),
                        foot: `${Math.max(
                          0,
                          cohortAnalytics.totalTasksSubmitted -
                            cohortAnalytics.totalProjectsSubmitted
                        )} practical + ${
                          cohortAnalytics.totalProjectsSubmitted
                        } project`,
                        color: "#2b7e50",
                      },
                    ].map((metric) => (
                      <div
                        key={metric.label}
                        className="panel"
                        style={{
                          padding: "13px 15px",
                          borderRadius: 15,
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 10.5,
                            color: "#78859a",
                            fontWeight: 600,
                          }}
                        >
                          {metric.label}
                        </div>
                        <div
                          style={{
                            fontSize: 21,
                            fontWeight: 800,
                            letterSpacing: "-0.6px",
                            color: metric.color,
                            marginTop: 6,
                          }}
                        >
                          {loading ? (
                            <MentorSkeletonBar
                              height={22}
                              width={60}
                              radius={7}
                            />
                          ) : (
                            metric.value
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 10,
                            color: "#8792a4",
                            marginTop: 3,
                          }}
                        >
                          {loading ? (
                            <MentorSkeletonBar
                              height={10}
                              width="75%"
                              radius={5}
                            />
                          ) : (
                            metric.foot
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {loading ? (
                    <div className="mentor-layout" style={{ marginTop: 14 }}>
                      {[1, 2].map((panelIdx) => (
                        <div key={panelIdx} className="panel" style={{ minWidth: 0 }}>
                          <MentorSkeletonBar
                            height={16}
                            width="45%"
                            radius={6}
                          />
                          <div style={{ marginTop: 14 }}>
                            <MentorSkeletonBar
                              height={210}
                              width="100%"
                              radius={12}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mentor-layout" style={{ marginTop: 14 }}>
                      <CohortLearnerPerformanceChart learners={learners} />
                      <CohortEngagementDistributionChart learners={learners} />
                    </div>
                  )}
                </>
              )}
            </section>

            <ReportsPanel role="mentor" />

            <section
              id="pending-requests"
              className="panel"
              style={{ marginTop: 18, marginBottom: 18 }}
            >
              <div className="panel-title">
                <div>
                  <h3>Student account requests</h3>
                  <span style={{ display: "block", marginTop: 4 }}>
                    Review contact details and approve pending student requests
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>
                    {loading ? "LOADING..." : `${pending.length} PENDING`}
                  </span>
                  <button
                    type="button"
                    onClick={() => loadMentorData({ manual: true, force: true })}
                    disabled={retrying}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "5px 9px",
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      background: "#fff",
                      color: "#4b5870",
                      fontSize: 10.5,
                      fontWeight: 700,
                      cursor: retrying ? "not-allowed" : "pointer",
                      opacity: retrying ? 0.65 : 1,
                    }}
                  >
                    <RefreshCw size={11} />
                    {retrying ? "Refreshing..." : "Refresh"}
                  </button>
                </div>
              </div>

              {approvalNotice && (
                <div
                  role={approvalNotice.type === "error" ? "alert" : "status"}
                  className="notice"
                  style={
                    approvalNotice.type === "error"
                      ? { background: "#fff0ef", color: "#a54c4c" }
                      : undefined
                  }
                >
                  {approvalNotice.text}
                </div>
              )}

              {loading ? (
                <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                  {[1, 2].map((idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "8px 0",
                      }}
                    >
                      <MentorSkeletonBar height={36} width={36} radius={99} />
                      <div style={{ flex: 1, display: "grid", gap: 6 }}>
                        <MentorSkeletonBar height={12} width="45%" radius={6} />
                        <MentorSkeletonBar height={10} width="65%" radius={5} />
                      </div>
                      <MentorSkeletonBar height={32} width={88} radius={10} />
                    </div>
                  ))}
                </div>
              ) : fetchError && pending.length === 0 ? (
                <div
                  role="alert"
                  style={{
                    marginTop: 12,
                    padding: "11px 13px",
                    borderRadius: 11,
                    background: "#fff2f0",
                    border: "1px solid #f4c6c0",
                    color: "#8f3229",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <span>Could not load pending student requests.</span>
                  <button
                    type="button"
                    onClick={() => loadMentorData({ manual: true, force: true })}
                    disabled={retrying}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "6px 10px",
                      borderRadius: 8,
                      border: "1px solid #e3a7a0",
                      background: "#fff",
                      color: "#8f3229",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: retrying ? "not-allowed" : "pointer",
                    }}
                  >
                    <RefreshCw size={11} />
                    {retrying ? "Retrying..." : "Retry"}
                  </button>
                </div>
              ) : pending.length === 0 ? (
                <p
                  style={{
                    fontSize: 12,
                    color: "#78859a",
                    lineHeight: 1.6,
                    margin: "12px 0 0",
                  }}
                >
                  No pending student account requests right now. New requests
                  from the student access page will appear here automatically.
                </p>
              ) : (
                <div style={{ marginTop: 8 }}>
                  {pending.map((student) => {
                    const isApproving = Boolean(approvingIds[student.id]);
                    return (
                      <div className="learner-row" key={student.id}>
                        <div className="avatar">
                          {initialsFor(student.full_name)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <b>{student.full_name}</b>
                          <span>
                            {student.email} · {student.phone} · Requested{" "}
                            {formatExactDateTime(student.created_at)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="primary-btn"
                          disabled={isApproving}
                          onClick={() => handleApproveStudent(student)}
                          style={{ opacity: isApproving ? 0.65 : 1 }}
                        >
                          {isApproving ? (
                            "Approving..."
                          ) : (
                            <>
                              Approve <Check size={13} />
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <MentorSubmissionsPanel
              submissions={submissions}
              submissionStats={submissionStats}
              loading={loading}
              fetchError={fetchError}
              retrying={retrying}
              onRetry={() => loadMentorData({ manual: true, force: true })}
              onFeedbackSaved={async () => {
                await loadMentorData({ force: true });
              }}
            />

            <div className="mentor-layout" style={{ marginTop: 20 }}>
              {/* Left Column: Searchable Learners + Expandable Academic Details */}
              <section id="learners" className="panel" style={{ minWidth: 0 }}>
                <div className="panel-title">
                  <div>
                    <h3>Your learners</h3>
                    <span style={{ display: "block", marginTop: 4 }}>
                      Real quiz scores &amp; submissions · Last sync {updated}
                    </span>
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 700, color: "#7358e8" }}>
                    {learnerFilter !== "all" || query.trim()
                      ? `${filtered.length} OF ${learners.length} SHOWN`
                      : `${learners.length} ACTIVE`}
                  </span>
                </div>

                <div style={{ position: "relative", margin: "15px 0 8px" }}>
                  <Search
                    size={14}
                    color="#929cad"
                    style={{ position: "absolute", top: 11, left: 11 }}
                  />
                  <input
                    className="field"
                    style={{ paddingLeft: 33, height: 35, fontSize: 11 }}
                    placeholder="Search your cohort by name or email..."
                    aria-label="Search learners"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>

                <div
                  role="group"
                  aria-label="Filter learners"
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    marginBottom: 8,
                  }}
                >
                  {(
                    [
                      { key: "all", label: "All", count: learners.length },
                      {
                        key: "needs_check_in",
                        label: "Needs Check-in",
                        count: checkInLearners.length,
                      },
                      {
                        key: "has_projects",
                        label: "Has Project Submissions",
                        count: projectLearnersCount,
                      },
                    ] as const
                  ).map((pill) => {
                    const active = learnerFilter === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setLearnerFilter(pill.key)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "6px 10px",
                          borderRadius: 99,
                          border: active
                            ? "1px solid #7358e8"
                            : "1px solid var(--line)",
                          background: active ? "#f0edff" : "#fff",
                          color: active ? "#5f45d6" : "#56637a",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        <span>{pill.label}</span>
                        <span
                          style={{
                            padding: "1px 6px",
                            borderRadius: 99,
                            background: active ? "#e2dbff" : "#f3f5f9",
                            color: active ? "#4f36c5" : "#6c798f",
                            fontSize: 10,
                          }}
                        >
                          {pill.count}
                        </span>
                      </button>
                    );
                  })}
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
                          padding: "10px 0",
                        }}
                      >
                        <MentorSkeletonBar height={36} width={36} radius={99} />
                        <div style={{ flex: 1, display: "grid", gap: 6 }}>
                          <MentorSkeletonBar height={12} width="42%" radius={6} />
                          <MentorSkeletonBar height={10} width="72%" radius={5} />
                        </div>
                        <MentorSkeletonBar height={26} width={62} radius={8} />
                      </div>
                    ))}
                  </div>
                ) : learners.length === 0 ? (
                  <p
                    style={{
                      fontSize: 12,
                      color: "#78859a",
                      lineHeight: 1.65,
                      marginTop: 14,
                    }}
                  >
                    No active student accounts yet. Once students sign up or
                    get approved, their lessons, quiz averages, and project
                    write-ups will appear here.
                  </p>
                ) : filtered.length === 0 ? (
                  <div
                    role="status"
                    style={{
                      marginTop: 12,
                      padding: "14px 14px",
                      borderRadius: 12,
                      background: "#f8f9fc",
                      border: "1px solid #e6eaf2",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <p
                      style={{
                        margin: 0,
                        fontSize: 12,
                        color: "#5d6a80",
                        lineHeight: 1.55,
                      }}
                    >
                      {query.trim()
                        ? `No learners match "${query.trim()}"${
                            learnerFilter === "needs_check_in"
                              ? " under Needs Check-in"
                              : learnerFilter === "has_projects"
                              ? " under Has Project Submissions"
                              : ""
                          }.`
                        : learnerFilter === "needs_check_in"
                        ? "No learners currently meet the Needs Check-in criteria."
                        : "No learners have submitted a weekly project yet."}
                    </p>
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setLearnerFilter("all");
                          setQuery("");
                        }}
                        style={{
                          padding: "6px 11px",
                          borderRadius: 8,
                          border: "1px solid #d7dcef",
                          background: "#fff",
                          color: "#5f45d6",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Return to All ({learners.length})
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    {filtered.map((l, i) => {
                      const isExpanded = expandedEmail === l.email;
                      const pctComplete = Math.round(
                        (l.days_completed / 90) * 100
                      );
                      const needsCheckIn = checkInEmailSet.has(l.email);

                      return (
                        <div
                          key={l.email}
                          style={{
                            borderBottom: "1px solid #f0f1f5",
                            padding: "6px 0",
                          }}
                        >
                          <div
                            className="learner-row"
                            style={{ borderBottom: 0, padding: "8px 0" }}
                          >
                            <div
                              className="avatar"
                              style={{
                                background: [
                                  "#ffc9a7",
                                  "#d4c6fc",
                                  "#b8e4c9",
                                  "#f3d48b",
                                ][i % 4],
                              }}
                            >
                              {initialsFor(l.full_name)}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  flexWrap: "wrap",
                                }}
                              >
                                <b>{l.full_name}</b>
                                {needsCheckIn && (
                                  <span
                                    style={{
                                      padding: "2px 7px",
                                      borderRadius: 99,
                                      background: "#fff4e5",
                                      color: "#b7701d",
                                      fontSize: 9,
                                      fontWeight: 700,
                                    }}
                                  >
                                    Check-in
                                  </span>
                                )}
                              </div>
                              <span
                                title={`Last active: ${formatExactDateTime(
                                  l.last_active_at
                                )}`}
                              >
                                Day {Math.max(1, l.days_started)} ·{" "}
                                {l.xp.toLocaleString()} XP · Quizzes:{" "}
                                {l.quizzes_completed}
                                {l.avg_quiz_pct !== null
                                  ? ` (${l.avg_quiz_pct}% avg)`
                                  : ""}{" "}
                                · Last active {formatLastSeen(l.last_active_at)}
                              </span>
                              <div
                                className="progress-track"
                                style={{ height: 4, marginTop: 7, width: 140 }}
                              >
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${Math.min(100, pctComplete)}%`,
                                    background: "#76c596",
                                  }}
                                />
                              </div>
                            </div>

                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <div className="learner-progress">
                                {pctComplete}%
                                <div
                                  style={{
                                    color: "#96a0ae",
                                    fontSize: 8,
                                    fontWeight: 500,
                                  }}
                                >
                                  {l.days_completed}/90
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedEmail((prev) =>
                                    prev === l.email ? null : l.email
                                  )
                                }
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "6px 9px",
                                  borderRadius: 9,
                                  border: "1px solid var(--line)",
                                  background: isExpanded ? "#f1edff" : "#fff",
                                  color: isExpanded ? "#5f45d6" : "#4b5870",
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp size={12} /> Hide
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown size={12} /> Details
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div
                              style={{
                                margin: "4px 0 10px",
                                padding: "14px 15px",
                                borderRadius: 14,
                                background: "#f8f9fd",
                                border: "1px solid #e3e8f3",
                                display: "grid",
                                gap: 14,
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  flexWrap: "wrap",
                                  gap: 8,
                                }}
                              >
                                <div style={{ fontSize: 11, color: "#5e6a80" }}>
                                  <b>{l.email}</b> · {l.projects_submitted}{" "}
                                  project{l.projects_submitted === 1 ? "" : "s"}{" "}
                                  · {l.tasks_submitted} task response
                                  {l.tasks_submitted === 1 ? "" : "s"}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => jumpToComposerFor(l.email)}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5,
                                    padding: "5px 10px",
                                    borderRadius: 8,
                                    border: 0,
                                    background: "#2b2545",
                                    color: "#fff",
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    cursor: "pointer",
                                  }}
                                >
                                  <MessageCircle size={11} /> Send feedback
                                </button>
                              </div>

                              <MentorDevicesPanel
                                learnerEmail={l.email}
                                learnerName={l.full_name}
                              />

                              {/* Recent Quiz Attempts */}
                              <div>
                                <div
                                  className="eyebrow"
                                  style={{ color: "#5f45d6", marginBottom: 6 }}
                                >
                                  RECENT QUIZ RESULTS (
                                  {l.recent_quizzes.length})
                                </div>
                                {l.recent_quizzes.length === 0 ? (
                                  <p
                                    style={{
                                      margin: 0,
                                      fontSize: 11.5,
                                      color: "#77849a",
                                    }}
                                  >
                                    No quiz attempts recorded yet.
                                  </p>
                                ) : (
                                  <div style={{ display: "grid", gap: 6 }}>
                                    {l.recent_quizzes.slice(0, 6).map((q, qIdx) => (
                                      <div
                                        key={`${q.day}-${q.attempt_number}-${qIdx}`}
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "space-between",
                                          gap: 8,
                                          padding: "8px 10px",
                                          borderRadius: 10,
                                          background: "#fff",
                                          border: "1px solid #e9edf5",
                                          fontSize: 11,
                                        }}
                                      >
                                        <div style={{ minWidth: 0 }}>
                                          <b style={{ color: "#27334a" }}>
                                            Day {q.day}: {q.title}
                                          </b>
                                          <div
                                            style={{
                                              color: "#77849a",
                                              fontSize: 10,
                                              marginTop: 2,
                                            }}
                                          >
                                            Attempt #{q.attempt_number} ·{" "}
                                            {formatExactDateTime(q.submitted_at)}{" "}
                                            · +{q.xp_awarded} XP
                                          </div>
                                        </div>
                                        <span
                                          style={{
                                            padding: "4px 8px",
                                            borderRadius: 99,
                                            fontSize: 10,
                                            fontWeight: 700,
                                            whiteSpace: "nowrap",
                                            background: q.passed
                                              ? "#eaf8f0"
                                              : "#fff4e5",
                                            color: q.passed
                                              ? "#2b7e50"
                                              : "#b7701d",
                                          }}
                                        >
                                          {q.score}/{q.total} ({q.percentage}%)
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Submitted Project & Practical Responses */}
                              <div>
                                <div
                                  className="eyebrow"
                                  style={{ color: "#2b7e50", marginBottom: 6 }}
                                >
                                  SUBMITTED PROJECTS &amp; TASK RESPONSES (
                                  {l.submissions.length})
                                </div>
                                {l.submissions.length === 0 ? (
                                  <p
                                    style={{
                                      margin: 0,
                                      fontSize: 11.5,
                                      color: "#77849a",
                                    }}
                                  >
                                    No project or practical responses submitted
                                    yet.
                                  </p>
                                ) : (
                                  <div style={{ display: "grid", gap: 8 }}>
                                    {l.submissions.slice(0, 6).map((s) => (
                                      <div
                                        key={`${s.day}-${s.updated_at}`}
                                        style={{
                                          padding: "9px 11px",
                                          borderRadius: 10,
                                          background: "#fff",
                                          border: "1px solid #e9edf5",
                                          display: "grid",
                                          gap: 6,
                                        }}
                                      >
                                        <div
                                          style={{
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            flexWrap: "wrap",
                                            gap: 6,
                                            fontSize: 11,
                                          }}
                                        >
                                          <b style={{ color: "#27334a" }}>
                                            <FileText
                                              size={11}
                                              style={{
                                                verticalAlign: "-1px",
                                                marginRight: 4,
                                              }}
                                            />
                                            Day {s.day}: {s.title}
                                          </b>
                                          <div
                                            style={{
                                              display: "flex",
                                              alignItems: "center",
                                              gap: 5,
                                            }}
                                          >
                                            <span
                                              style={{
                                                padding: "2px 7px",
                                                borderRadius: 99,
                                                fontSize: 9.5,
                                                fontWeight: 700,
                                                background: s.is_project
                                                  ? "#f0edff"
                                                  : "#eef6f2",
                                                color: s.is_project
                                                  ? "#5f45d6"
                                                  : "#2b7e50",
                                              }}
                                            >
                                              {s.is_project
                                                ? "Project"
                                                : "Practical task"}
                                            </span>
                                            <span
                                              style={{
                                                padding: "2px 7px",
                                                borderRadius: 99,
                                                fontSize: 9.5,
                                                fontWeight: 700,
                                                background:
                                                  s.review_status === "reviewed"
                                                    ? "#eaf8f0"
                                                    : "#fff4e5",
                                                color:
                                                  s.review_status === "reviewed"
                                                    ? "#2b7e50"
                                                    : "#b7701d",
                                              }}
                                            >
                                              {s.review_status === "reviewed"
                                                ? "Reviewed ✓"
                                                : "Pending review"}
                                            </span>
                                            <span
                                              style={{
                                                fontSize: 9.5,
                                                color: "#77849a",
                                              }}
                                            >
                                              {formatExactDateTime(s.updated_at)}
                                            </span>
                                          </div>
                                        </div>
                                        <div
                                          style={{
                                            fontSize: 11.5,
                                            lineHeight: 1.6,
                                            color: "#3d4a60",
                                            background: "#f8f9fc",
                                            padding: "8px 10px",
                                            borderRadius: 8,
                                            whiteSpace: "pre-wrap",
                                            wordBreak: "break-word",
                                          }}
                                        >
                                          {s.task_response}
                                        </div>
                                        {s.mentor_feedback && (
                                          <div
                                            style={{
                                              fontSize: 11,
                                              lineHeight: 1.55,
                                              color: "#246644",
                                              background: "#eef8f2",
                                              padding: "7px 9px",
                                              borderRadius: 8,
                                              whiteSpace: "pre-wrap",
                                            }}
                                          >
                                            <b>Mentor feedback:</b>{" "}
                                            {s.mentor_feedback}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Right Column: Real Mentor Focus + Functional Mentor Notes Composer & History */}
              <section style={{ minWidth: 0 }}>
                <div className="panel">
                  <div className="panel-title">
                    <h3>Mentor&apos;s focus today</h3>
                    <span>LIVE COHORT SIGNALS</span>
                  </div>

                  {[
                    {
                      icon: <Flame size={15} />,
                      title: topLearner
                        ? `Top progress: ${topLearner.full_name}`
                        : "Cohort milestones",
                      text: topLearner
                        ? `${topLearner.days_completed}/90 days completed · ${topLearner.xp.toLocaleString()} XP earned.`
                        : "Student XP and day milestones will appear once learners start Day 1.",
                    },
                    {
                      icon: <CircleHelp size={15} />,
                      title: `${checkInLearners.length} ${
                        checkInLearners.length === 1
                          ? "learner needs"
                          : "learners need"
                      } a check-in`,
                      text:
                        checkInLearners.length > 0
                          ? checkInLearners
                              .slice(0, 3)
                              .map((c) => firstNameOf(c.full_name))
                              .join(", ") +
                            (checkInLearners.length > 3
                              ? ` +${checkInLearners.length - 3} more`
                              : "") +
                            ` (inactive ${INACTIVE_CHECKIN_DAYS}+ days or quiz avg < ${CHECKIN_QUIZ_THRESHOLD}%).`
                          : learners.length > 0
                          ? "All active learners are engaged and scoring 70%+."
                          : "Check-in flags trigger from real inactivity or low quiz averages.",
                    },
                    {
                      icon: <BookOpen size={15} />,
                      title: `${totalProjectsSubmitted} project deliverable${
                        totalProjectsSubmitted === 1 ? "" : "s"
                      } submitted`,
                      text:
                        totalProjectsSubmitted > 0
                          ? "Expand a learner row to inspect project write-ups and quiz results."
                          : "Project deliverables appear here once students submit weekly projects.",
                    },
                  ].map((x, i) => (
                    <div className="task-row" key={x.title}>
                      <div
                        className="stat-icon"
                        style={
                          {
                            "--statcolor": ["#e69b37", "#7358e8", "#459b70"][i],
                            "--statbg": ["#fff5e5", "#f0edff", "#eaf8f0"][i],
                          } as React.CSSProperties
                        }
                      >
                        {x.icon}
                      </div>
                      <div className="task-copy">
                        <b>{x.title}</b>
                        <span>{x.text}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Phase 3: Functional Mentor Note Composer & Sent History */}
                <div
                  id="messages"
                  className="mentor-card"
                  style={{ marginTop: 16 }}
                >
                  <div className="mentor-head">
                    <div className="mentor-avatar">
                      <MessageCircle size={15} />
                    </div>
                    <div>
                      <b>Send student feedback</b>
                      <span>
                        Notes appear directly in the student&apos;s Mentor
                        Feedback section
                      </span>
                    </div>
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
                          padding: "10px 0",
                        }}
                      >
                        <MentorSkeletonBar height={36} width={36} radius={99} />
                        <div style={{ flex: 1, display: "grid", gap: 6 }}>
                          <MentorSkeletonBar height={12} width="42%" radius={6} />
                          <MentorSkeletonBar height={10} width="72%" radius={5} />
                        </div>
                        <MentorSkeletonBar height={26} width={62} radius={8} />
                      </div>
                    ))}
                  </div>
                ) : learners.length === 0 ? (
                    <p style={{ marginTop: 10 }}>
                      No active learners to message yet. Approve or wait for a
                      student account to send personalized feedback.
                    </p>
                  ) : (
                    <form
                      onSubmit={handleSendNote}
                      style={{
                        marginTop: 12,
                        display: "grid",
                        gap: 9,
                      }}
                    >
                      <label
                        htmlFor="mentor-note-learner"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: "#5c4d30",
                        }}
                      >
                        Select learner
                      </label>
                      <select
                        id="mentor-note-learner"
                        className="field"
                        value={selectedLearnerEmail}
                        onChange={(e) =>
                          setSelectedLearnerEmail(e.target.value)
                        }
                        style={{
                          padding: "9px 11px",
                          fontSize: 12,
                          background: "#fff",
                        }}
                      >
                        {learners.map((l) => (
                          <option key={l.email} value={l.email}>
                            {l.full_name} ({l.email})
                          </option>
                        ))}
                      </select>

                      <label
                        htmlFor="mentor-note-text"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: "#5c4d30",
                        }}
                      >
                        Feedback message
                      </label>
                      <textarea
                        id="mentor-note-text"
                        className="task-area"
                        rows={3}
                        maxLength={2000}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Share encouragement, review a project submission, or suggest what to revise next..."
                        style={{ background: "#fff", fontSize: 12 }}
                      />

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontSize: 10, color: "#8c7a56" }}>
                          {note.trim().length} / 2000 characters
                        </span>
                        <button
                          type="submit"
                          className="primary-btn"
                          disabled={
                            sendingNote ||
                            !selectedLearnerEmail ||
                            !note.trim()
                          }
                          style={{
                            opacity:
                              sendingNote ||
                              !selectedLearnerEmail ||
                              !note.trim()
                                ? 0.65
                                : 1,
                          }}
                        >
                          <Send size={13} />
                          {sendingNote ? "Sending..." : "Send feedback"}
                        </button>
                      </div>

                      {noteSuccess && (
                        <div
                          className="notice"
                          role="status"
                          style={{ marginTop: 2 }}
                        >
                          {noteSuccess}
                        </div>
                      )}
                      {noteError && (
                        <div
                          className="notice"
                          role="alert"
                          style={{
                            marginTop: 2,
                            background: "#fff0ef",
                            color: "#a54c4c",
                          }}
                        >
                          {noteError}
                        </div>
                      )}
                    </form>
                  )}

                  {/* Sent Mentor Notes History */}
                  <div
                    style={{
                      marginTop: 14,
                      paddingTop: 12,
                      borderTop: "1px solid rgba(143,130,98,0.22)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 8,
                      }}
                    >
                      <b style={{ fontSize: 11.5, color: "#4e452f" }}>
                        Sent mentor notes ({mentorNotes.length})
                      </b>
                      <span style={{ fontSize: 9.5, color: "#8c7a56" }}>
                        LATEST FIRST
                      </span>
                    </div>

                    {mentorNotes.length === 0 ? (
                      <p style={{ margin: 0, fontSize: 11.5 }}>
                        No mentor notes sent yet.
                      </p>
                    ) : (
                      <div
                        style={{
                          display: "grid",
                          gap: 7,
                          maxHeight: 260,
                          overflowY: "auto",
                        }}
                      >
                        {mentorNotes.map((m) => (
                          <div
                            key={m.id}
                            style={{
                              background: "rgba(255,255,255,0.82)",
                              borderRadius: 10,
                              padding: "9px 11px",
                              fontSize: 11.5,
                              color: "#4e452f",
                              lineHeight: 1.55,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                gap: 6,
                                fontSize: 10,
                                fontWeight: 700,
                                color: "#705d39",
                                marginBottom: 3,
                              }}
                            >
                              <span>
                                To {m.learner_name} ({m.learner_email})
                              </span>
                              <span>
                                <Clock3
                                  size={10}
                                  style={{
                                    verticalAlign: "-1px",
                                    marginRight: 3,
                                  }}
                                />
                                {formatExactDateTime(m.created_at)}
                              </span>
                            </div>
                            {m.note}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Cohort Snapshot (honest empty state, zero fake counts) */}
                <div id="sessions" className="panel" style={{ marginTop: 16 }}>
                  <div className="panel-title">
                    <h3>Cohort activity summary</h3>
                    <span>REAL DATABASE DATA</span>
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
                          padding: "10px 0",
                        }}
                      >
                        <MentorSkeletonBar height={36} width={36} radius={99} />
                        <div style={{ flex: 1, display: "grid", gap: 6 }}>
                          <MentorSkeletonBar height={12} width="42%" radius={6} />
                          <MentorSkeletonBar height={10} width="72%" radius={5} />
                        </div>
                        <MentorSkeletonBar height={26} width={62} radius={8} />
                      </div>
                    ))}
                  </div>
                ) : learners.length === 0 ? (
                    <p style={{ fontSize: 11.5, color: "#78859a", marginTop: 10 }}>
                      No student activity recorded yet. Activity summaries will
                      appear as learners complete daily lessons and quizzes.
                    </p>
                  ) : (
                    <div
                      style={{
                        display: "grid",
                        gap: 8,
                        marginTop: 10,
                        fontSize: 12,
                        color: "#4e5b72",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>Learners active in last 24h / 7d</span>
                        <b>
                          {cohortAnalytics.activeLast24h} /{" "}
                          {cohortAnalytics.activeLast7d}
                        </b>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>Cohort average quiz performance</span>
                        <b>
                          {cohortAnalytics.cohortAvgQuizPct !== null
                            ? `${cohortAnalytics.cohortAvgQuizPct}%`
                            : "No quizzes yet"}
                        </b>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>Total quizzes scored across cohort</span>
                        <b>{cohortAnalytics.totalQuizzesCompleted}</b>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>Total practical &amp; project write-ups</span>
                        <b>{totalTasksSubmitted}</b>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>Weekly project deliverables submitted</span>
                        <b>{totalProjectsSubmitted}</b>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>Completed lesson days across cohort</span>
                        <b>{cohortAnalytics.totalDaysCompleted}</b>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>

            <div
              className="panel"
              style={{ marginTop: 18, background: "#f0f7ff" }}
            >
              <div className="panel-title">
                <h3>
                  <Award
                    size={15}
                    color="#689fd7"
                    style={{ verticalAlign: "-3px", marginRight: 5 }}
                  />
                  Mentoring guide
                </h3>
                <span>90-DAY DATA ANALYTICS PATH</span>
              </div>
              <p
                style={{
                  fontSize: 11.5,
                  color: "#5b718c",
                  lineHeight: 1.65,
                  margin: "10px 0 0",
                }}
              >
                Use the learner details view to inspect recent quiz accuracy and
                project write-ups before sending tailored guidance through
                Mentor Feedback.
              </p>
            </div>
          </div>
        </main>
      </div>
    </PortalGate>
  );
}
