"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Compass,
  HelpCircle,
  Lightbulb,
  LockKeyhole,
  LogOut,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
  Zap,
} from "lucide-react";
import PortalGate from "@/components/PortalGate";
import type { CourseDay, DayLesson } from "@/lib/curriculum";
import { buildTeachingSlides } from "@/lib/lesson-slides";

type PublicQuestion = {
  id: string;
  q: string;
  o: string[];
};

type GradedQuestion = {
  id: string;
  q: string;
  o: string[];
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
};

type QuizSubmission = {
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  xpAwarded: number;
  submittedAt?: string;
  results: GradedQuestion[];
};

type ProgressRow = {
  day: number;
  status: string;
  task_response: string;
  xp_earned: number;
  practice_xp_earned: number;
  quiz_xp_earned: number;
  quiz_completed: boolean;
  review_status?: "pending" | "reviewed";
  mentor_feedback?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
};

type SessionUser = {
  name: string;
  email: string;
  role: string;
};

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

export default function DayWorkspace({
  courseDay,
  lesson,
  initialMaxUnlockedDay = 1,
}: {
  courseDay: CourseDay;
  lesson: DayLesson;
  initialMaxUnlockedDay?: number;
}) {
  const n = courseDay.day;
  const maxPracticeXp =
    courseDay.kind === "project" ? 250 : courseDay.kind === "boss" ? 0 : 50;
  const maxQuizXp = courseDay.kind === "boss" ? courseDay.xp : 50;

  const [user, setUser] = useState<SessionUser | null>(null);
  const [section, setSection] = useState<"Learn" | "Practice" | "Quiz">(
    courseDay.kind === "boss" ? "Quiz" : "Learn"
  );
  const slides = useMemo(
    () => buildTeachingSlides(courseDay, lesson),
    [courseDay, lesson]
  );
  const [slideIndex, setSlideIndex] = useState(0);
  const activeSlide =
    slides[Math.min(slideIndex, Math.max(0, slides.length - 1))];
  const slideProgressPct =
    slides.length > 0 ? Math.round(((slideIndex + 1) / slides.length) * 100) : 100;
  const isFirstSlide = slideIndex <= 0;
  const isLastSlide = slideIndex >= slides.length - 1;

  useEffect(() => {
    setSlideIndex(0);
  }, [n]);
  const [task, setTask] = useState("");
  const [savingTask, setSavingTask] = useState(false);
  const [taskSavedNotice, setTaskSavedNotice] = useState("");
  const [taskError, setTaskError] = useState("");

  const [dayProgress, setDayProgress] = useState<ProgressRow | null>(null);
  const [maxUnlockedDay, setMaxUnlockedDay] = useState(initialMaxUnlockedDay);
  const [totalXp, setTotalXp] = useState(0);

  // Interactive explorers on Day 1 / Day 16
  const [order, setOrder] = useState([
    "Collect",
    "Clean",
    "Ask",
    "Visualise",
    "Decide",
    "Analyse",
  ]);
  const [queryStep, setQueryStep] = useState(0);
  const [hintIndex, setHintIndex] = useState(0);

  // Personalized 5-question quiz state
  const [quizLoading, setQuizLoading] = useState(true);
  const [quizError, setQuizError] = useState("");
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [bankSize, setBankSize] = useState(20);
  const [attemptOffset, setAttemptOffset] = useState(0);
  const [attemptNumber, setAttemptNumber] = useState(1);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submission, setSubmission] = useState<QuizSubmission | null>(null);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  const loadQuiz = useCallback(
    async (retake = false) => {
      setQuizLoading(true);
      setQuizError("");
      try {
        const res = await fetch(
          `/api/quiz?day=${n}${retake ? "&retake=1" : ""}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!res.ok) {
          setQuizError(data.error || "Could not load quiz questions.");
          return;
        }
        setQuestions(data.questions || []);
        setBankSize(data.bankSize || 20);
        setAttemptOffset(data.attemptOffset ?? 0);
        setAttemptNumber(data.attemptNumber ?? 1);
        setSubmission(data.submission ?? null);
        setAnswers({});
      } catch {
        setQuizError("Network error while loading quiz.");
      } finally {
        setQuizLoading(false);
      }
    },
    [n]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [sessionRes, progressRes] = await Promise.all([
          fetch("/api/auth/session?role=student", { cache: "no-store" }),
          fetch("/api/progress", { cache: "no-store" }),
        ]);
        if (!active) return;

        if (sessionRes.ok) {
          const s = await sessionRes.json();
          if (s.user) setUser(s.user);
        }

        if (progressRes.ok) {
          const p = await progressRes.json();
          const rows: ProgressRow[] = p.progress || [];
          setTotalXp(rows.reduce((sum, r) => sum + (r.xp_earned || 0), 0));
          if (typeof p.maxUnlockedDay === "number") {
            setMaxUnlockedDay(p.maxUnlockedDay);
          }
          const mine = rows.find((r) => r.day === n) ?? null;
          if (mine) {
            setDayProgress(mine);
            if (mine.task_response) setTask(mine.task_response);
          }
        }
      } catch {
        // Ignore transient load error; PortalGate handles session redirect
      }
    })();
    loadQuiz(false);
    return () => {
      active = false;
    };
  }, [n, loadQuiz]);

  async function savePractice() {
    const trimmed = task.trim();
    if (courseDay.kind !== "boss" && trimmed.length < 10) {
      setTaskError(
        "Please write your practical task response (at least 10 characters) before submitting."
      );
      return;
    }

    setSavingTask(true);
    setTaskError("");
    setTaskSavedNotice("");
    try {
      const res = await fetch("/api/progress", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          day: n,
          status: "completed",
          taskResponse: trimmed,
          xp: maxPracticeXp,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTaskError(data.error || "Could not save your work.");
        return;
      }
      if (typeof data.maxUnlockedDay === "number") {
        setMaxUnlockedDay(data.maxUnlockedDay);
      }
      if (data.progress) {
        const prevXp = dayProgress?.xp_earned ?? 0;
        const newXp = data.progress.xp_earned ?? prevXp;
        setDayProgress(data.progress);
        setTotalXp((curr) => curr + Math.max(0, newXp - prevXp));
      }
      const nowComplete = data.progress?.status === "completed";
      setTaskSavedNotice(
        nowComplete
          ? `Practical task saved (+${maxPracticeXp} XP)! Day ${n} is complete${n < 90 ? ` — Day ${n + 1} is now unlocked!` : "!"}`
          : `Practical task saved (+${maxPracticeXp} XP)! Now pass the 5-question quiz (at least 3/5) to unlock Day ${n + 1}.`
      );
    } catch {
      setTaskError("Network error while saving progress.");
    } finally {
      setSavingTask(false);
    }
  }

  async function submitQuiz(e: React.FormEvent) {
    e.preventDefault();
    if (questions.length === 0) return;
    const allAnswered = questions.every((q) => typeof answers[q.id] === "number");
    if (!allAnswered) {
      setQuizError("Please answer all 5 questions before submitting.");
      return;
    }

    setSubmittingQuiz(true);
    setQuizError("");
    try {
      const res = await fetch("/api/quiz", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          day: n,
          answers,
          attemptOffset,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuizError(data.error || "Could not grade quiz.");
        return;
      }
      setSubmission(data.submission);
      setAttemptNumber(data.attemptNumber ?? attemptNumber);
      if (typeof data.maxUnlockedDay === "number") {
        setMaxUnlockedDay(data.maxUnlockedDay);
      }
      if (data.progress) {
        const prevXp = dayProgress?.xp_earned ?? 0;
        const newXp = data.progress.xp_earned ?? prevXp;
        setDayProgress(data.progress);
        setTotalXp((curr) => curr + Math.max(0, newXp - prevXp));
      }
    } catch {
      setQuizError("Network error while submitting quiz.");
    } finally {
      setSubmittingQuiz(false);
    }
  }

  const practiceDone =
    courseDay.kind === "boss"
      ? true
      : (dayProgress?.task_response?.trim().length ?? 0) >= 10 ||
        (dayProgress?.practice_xp_earned ?? 0) > 0 ||
        dayProgress?.status === "completed";
  const quizDone =
    Boolean(submission?.passed) || Boolean(dayProgress?.quiz_completed);
  const sessionCompleted = dayProgress?.status === "completed";
  const nextUnlocked = n < 90 && (sessionCompleted || n + 1 <= maxUnlockedDay);
  const answeredCount = questions.filter(
    (q) => typeof answers[q.id] === "number"
  ).length;

  const hints = [
    courseDay.guided || "Read the business context and identify the core metric first.",
    `Focus on ${courseDay.concepts || courseDay.quizFocus || courseDay.title}.`,
    lesson.commonMistake,
  ];

  const completedSteps =
    (section !== "Learn" || practiceDone || quizDone ? 1 : 0) +
    (practiceDone ? 1 : 0) +
    (quizDone ? 1 : 0);
  const pctDone = Math.round((completedSteps / 3) * 100);

  return (
    <PortalGate role="student">
      <div className="shell">
        <aside className="sidebar">
          <Link className="brand" href="/">
            <div className="brand-mark">E</div>
            <div>
              <div className="brand-name">E-Learning Platform</div>
              <div className="brand-sub">LEARN WITHOUT LIMITS</div>
            </div>
          </Link>

          <div className="side-label">TODAY&apos;S SESSION</div>
          <nav className="nav-list">
            <div className="nav-link active">
              <BookOpen />
              {courseDay.kind === "project"
                ? `Day ${n} · Project`
                : courseDay.kind === "boss"
                ? `Day ${n} · Boss Quiz`
                : `Day ${n} · Lesson`}
            </div>
            <Link className="nav-link" href="/">
              <Compass />
              Dashboard overview
            </Link>
            <Link className="nav-link" href="/?tab=journey">
              <Sparkles />
              90-day journey
            </Link>
            <Link className="nav-link" href="/?tab=review">
              <Trophy />
              Review &amp; scores
            </Link>
          </nav>

          <div className="side-world">
            <div className="side-label">SESSION JUMP</div>
            <div style={{ display: "flex", gap: 6, padding: "0 4px" }}>
              {n > 1 && (
                <Link
                  href={`/day/${n - 1}`}
                  className="nav-link"
                  style={{
                    flex: 1,
                    justifyContent: "center",
                    padding: "8px 10px",
                    fontSize: 11,
                    background: "#312d49",
                  }}
                >
                  ← Day {n - 1}
                </Link>
              )}
              {n < 90 && (
                <Link
                  href={`/day/${n + 1}`}
                  className="nav-link"
                  style={{
                    flex: 1,
                    justifyContent: "center",
                    padding: "8px 10px",
                    fontSize: 11,
                    background: "#312d49",
                  }}
                >
                  Day {n + 1} →
                </Link>
              )}
            </div>
          </div>

          <div className="profile-mini">
            <div className="avatar">{initialsFor(user?.name || "Student")}</div>
            <div className="profile-copy">
              <b>{user?.name || "Student"}</b>
              <span>{user?.email || "Learning profile"}</span>
            </div>
            <button
              className="profile-more"
              title="Log out"
              aria-label="Log out"
              style={{ background: "transparent", border: 0 }}
              onClick={async () => {
                await fetch("/api/auth/logout?role=student", { method: "POST" });
                location.href = "/student/login";
              }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </aside>

        <main className="main">
          <header className="topbar">
            <Link href="/" className="crumb">
              <ArrowLeft
                size={13}
                style={{ verticalAlign: "-2px", marginRight: 7 }}
              />
              Learning space{" "}
              <span style={{ padding: "0 7px", color: "#c1c7d1" }}>/</span>
              <b>
                Day {n} · {courseDay.world}
              </b>
            </Link>
            <div className="top-actions">
              <div className="xp-pill">
                <Zap size={13} /> {totalXp.toLocaleString()} XP total
              </div>
            </div>
          </header>

          <div className="content lesson-area">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">
                  WEEK {courseDay.week} · {courseDay.world.toUpperCase()}
                </div>
                <h1 style={{ fontSize: 30 }}>
                  Day {n}: {courseDay.title.replace("PROJECT: ", "")}
                </h1>
                <p>
                  <Clock3
                    size={13}
                    style={{ verticalAlign: "-2px", marginRight: 5 }}
                  />
                  {courseDay.kind === "boss"
                    ? `${courseDay.minutes} min · Week ${courseDay.week} Revision & Auto-Scored Quiz`
                    : courseDay.kind === "project"
                    ? `${courseDay.minutes} min · Project Studio & Quiz`
                    : `${courseDay.minutes} min · Detailed Lesson, Example & 5-Question Quiz`}
                </p>
              </div>
              <div className="date-chip">
                {dayProgress?.status === "completed" && quizDone
                  ? `Session complete (${dayProgress.xp_earned} XP) ✓`
                  : `+${courseDay.xp} XP available`}
              </div>
            </div>

            <div className="lesson-layout">
              <section>
                {/* Step selector */}
                <div className="lesson-card">
                  <div className="panel-title">
                    <h2>Session Guide</h2>
                    <span>
                      {courseDay.kind === "boss"
                        ? "REVISION & QUIZ"
                        : "3-STEP FLOW"}
                    </span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      marginTop: 14,
                    }}
                  >
                    {(
                      [
                        {
                          key: "Learn",
                          label: "1. Detailed Lesson & Example",
                        },
                        ...(courseDay.kind === "boss"
                          ? []
                          : [
                              {
                                key: "Practice",
                                label:
                                  courseDay.kind === "project"
                                    ? "2. Project Brief & Submit"
                                    : "2. Practice & Task",
                              },
                            ]),
                        {
                          key: "Quiz",
                          label:
                            courseDay.kind === "boss"
                              ? "2. Quiz (5 Auto-Scored Questions)"
                              : "3. Quiz (5 Auto-Scored Questions)",
                        },
                      ] as Array<{ key: "Learn" | "Practice" | "Quiz"; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setSection(tab.key)}
                        style={{
                          border:
                            section === tab.key
                              ? "1.5px solid #7358e8"
                              : "1px solid #e9edf4",
                          background: section === tab.key ? "#f1edff" : "#fff",
                          color: section === tab.key ? "#4e38b8" : "#647287",
                          padding: "9px 14px",
                          borderRadius: 10,
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* STEP 1: SLIDE-BY-SLIDE TEACHING FORMAT */}
                {section === "Learn" && activeSlide && (
                  <>
                    <div className="lesson-card" style={{ padding: "22px 24px" }}>
                      {/* Slide Progress Bar & Header */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 10,
                          marginBottom: 10,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              padding: "4px 10px",
                              borderRadius: 99,
                              background: "#f1edff",
                              color: "#5f45d6",
                              fontSize: 10.5,
                              fontWeight: 800,
                              letterSpacing: 0.4,
                              textTransform: "uppercase",
                            }}
                          >
                            {activeSlide.groupLabel}
                          </span>
                          <span
                            className="eyebrow"
                            style={{ color: "#4e5d75" }}
                          >
                            SLIDE {slideIndex + 1} OF {slides.length}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: "#3d8762",
                            background: "#eaf8f0",
                            padding: "4px 10px",
                            borderRadius: 99,
                          }}
                        >
                          {slideProgressPct}% complete
                        </span>
                      </div>

                      {/* Visual slide progress track */}
                      <div
                        className="progress-track"
                        style={{ height: 6, marginBottom: 12 }}
                        role="progressbar"
                        aria-valuenow={slideIndex + 1}
                        aria-valuemin={1}
                        aria-valuemax={slides.length}
                        aria-label="Lesson slide progress"
                      >
                        <div
                          className="progress-fill"
                          style={{
                            width: `${slideProgressPct}%`,
                            background:
                              "linear-gradient(90deg, #7358e8, #42a777)",
                            transition: "width 0.25s ease",
                          }}
                        />
                      </div>

                      {/* Clickable slide indicator strip */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          overflowX: "auto",
                          paddingBottom: 6,
                          marginBottom: 18,
                          borderBottom: "1px solid #edf0f6",
                        }}
                      >
                        {slides.map((s, idx) => {
                          const isCurrent = idx === slideIndex;
                          const isVisited = idx < slideIndex;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSlideIndex(idx)}
                              title={`Slide ${idx + 1}: ${s.heading}`}
                              style={{
                                flex: "0 0 auto",
                                minWidth: 28,
                                height: 26,
                                padding: "0 7px",
                                borderRadius: 8,
                                border: isCurrent
                                  ? "1.5px solid #7358e8"
                                  : "1px solid #e4e8f2",
                                background: isCurrent
                                  ? "#7358e8"
                                  : isVisited
                                  ? "#eaf8f0"
                                  : "#f8f9fc",
                                color: isCurrent
                                  ? "#fff"
                                  : isVisited
                                  ? "#2b7e50"
                                  : "#647287",
                                fontSize: 10.5,
                                fontWeight: 700,
                                cursor: "pointer",
                              }}
                            >
                              {idx + 1}
                            </button>
                          );
                        })}
                      </div>

                      {/* Single-topic Slide Content */}
                      <article>
                        <h2
                          style={{
                            fontSize: 22,
                            lineHeight: 1.25,
                            letterSpacing: -0.4,
                            color: "#1f283d",
                            margin: "0 0 12px",
                          }}
                        >
                          {activeSlide.heading}
                        </h2>

                        <p
                          style={{
                            fontSize: 14,
                            lineHeight: 1.85,
                            color: "#39465e",
                            margin: 0,
                          }}
                        >
                          {activeSlide.explanation}
                        </p>

                        {/* Example callout */}
                        {activeSlide.exampleText && (
                          <div
                            style={{
                              marginTop: 16,
                              padding: "13px 15px",
                              borderRadius: 12,
                              borderLeft: "3px solid #7358e8",
                              background: "#f8f6ff",
                            }}
                          >
                            <div
                              className="eyebrow"
                              style={{ color: "#684ee0", marginBottom: 5 }}
                            >
                              {activeSlide.exampleLabel || "Example"}
                            </div>
                            <p
                              style={{
                                margin: 0,
                                fontSize: 13,
                                lineHeight: 1.7,
                                color: "#3d3664",
                              }}
                            >
                              {activeSlide.exampleText}
                            </p>
                          </div>
                        )}

                        {/* Structured Table */}
                        {activeSlide.tableData && (
                          <div
                            style={{
                              marginTop: 16,
                              overflowX: "auto",
                              borderRadius: 12,
                              border: "1px solid #dfe5f0",
                            }}
                          >
                            <table
                              style={{
                                width: "100%",
                                borderCollapse: "collapse",
                                fontSize: 12.5,
                                textAlign: "left",
                              }}
                            >
                              <thead>
                                <tr style={{ background: "#eef6f2" }}>
                                  {activeSlide.tableData.headers.map((h, i) => (
                                    <th
                                      key={i}
                                      style={{
                                        padding: "9px 12px",
                                        fontWeight: 800,
                                        color: "#225e43",
                                        borderBottom: "1px solid #d5e6dc",
                                      }}
                                    >
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {activeSlide.tableData.rows.map((row, rIdx) => (
                                  <tr
                                    key={rIdx}
                                    style={{
                                      background:
                                        rIdx % 2 === 0 ? "#fff" : "#fafbfd",
                                    }}
                                  >
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        style={{
                                          padding: "8px 12px",
                                          color: "#36435a",
                                          borderBottom: "1px solid #edf0f6",
                                        }}
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Formula or Code Snippet */}
                        {activeSlide.codeSnippet && (
                          <div
                            style={{
                              marginTop: 14,
                              background: "#24203b",
                              color: "#f5f3ff",
                              borderRadius: 12,
                              padding: "12px 14px",
                              fontFamily:
                                "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                              fontSize: 12,
                              lineHeight: 1.65,
                              whiteSpace: "pre-wrap",
                              overflowX: "auto",
                            }}
                          >
                            {activeSlide.codeSnippet}
                          </div>
                        )}

                        {/* Step-by-step Walkthrough */}
                        {activeSlide.steps && activeSlide.steps.length > 0 && (
                          <div style={{ marginTop: 16 }}>
                            <div
                              style={{
                                fontSize: 11,
                                fontWeight: 800,
                                letterSpacing: 0.8,
                                textTransform: "uppercase",
                                color: "#684ee0",
                                marginBottom: 8,
                              }}
                            >
                              Step-by-step walkthrough
                            </div>
                            <ol
                              style={{
                                margin: 0,
                                paddingLeft: 18,
                                color: "#3d4659",
                                fontSize: 13,
                                lineHeight: 1.75,
                              }}
                            >
                              {activeSlide.steps.map((st, i) => (
                                <li key={i} style={{ marginBottom: 4 }}>
                                  {st}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}

                        {/* Worked Result */}
                        {activeSlide.resultText && (
                          <div
                            style={{
                              marginTop: 14,
                              padding: "11px 14px",
                              borderRadius: 11,
                              background: "#e9f8ef",
                              border: "1px solid #cdebd9",
                              color: "#256644",
                              fontSize: 12.5,
                              lineHeight: 1.65,
                            }}
                          >
                            <b>Result:</b> {activeSlide.resultText}
                          </div>
                        )}

                        {/* Common Mistake Warning */}
                        {activeSlide.warningText && (
                          <div
                            style={{
                              marginTop: 16,
                              padding: "12px 14px",
                              borderRadius: 12,
                              background: "#fff6ea",
                              border: "1px solid #fae3c0",
                              color: "#7a5219",
                              fontSize: 12.5,
                              lineHeight: 1.65,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                                fontWeight: 800,
                                marginBottom: 4,
                              }}
                            >
                              <AlertTriangle size={14} /> Watch out for this
                              common mistake
                            </div>
                            {activeSlide.warningText}
                          </div>
                        )}

                        {/* Bullets / Key Takeaways */}
                        {activeSlide.bullets && activeSlide.bullets.length > 0 && (
                          <div style={{ marginTop: 16 }}>
                            <div
                              className="eyebrow"
                              style={{ marginBottom: 8 }}
                            >
                              {activeSlide.id.includes("overview")
                                ? "TOPICS IN THIS SESSION"
                                : "KEY TAKEAWAYS"}
                            </div>
                            <ul
                              style={{
                                margin: 0,
                                paddingLeft: 18,
                                fontSize: 13,
                                lineHeight: 1.75,
                                color: "#3e4b61",
                              }}
                            >
                              {activeSlide.bullets.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Worked Visual Diagram (from topic-diagrams.ts) */}
                        {activeSlide.diagram && (
                          <figure
                            style={{
                              margin: "18px 0 0",
                              padding: 10,
                              borderRadius: 14,
                              border: "1px solid #d9e5ee",
                              background: "#f9fbfd",
                            }}
                          >
                            <img
                              src={activeSlide.diagram.url}
                              alt={activeSlide.diagram.alt}
                              loading="lazy"
                              decoding="async"
                              style={{
                                display: "block",
                                width: "100%",
                                height: "auto",
                                borderRadius: 9,
                              }}
                            />
                            <figcaption
                              style={{
                                marginTop: 7,
                                textAlign: "center",
                                fontSize: 11.5,
                                color: "#5f7488",
                                fontWeight: 600,
                              }}
                            >
                              {activeSlide.diagram.caption}
                            </figcaption>
                          </figure>
                        )}
                      </article>

                      {/* Slide Navigation Controls */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 10,
                          marginTop: 22,
                          paddingTop: 16,
                          borderTop: "1px solid #edf0f6",
                        }}
                      >
                        <button
                          type="button"
                          disabled={isFirstSlide}
                          onClick={() =>
                            setSlideIndex((prev) => Math.max(0, prev - 1))
                          }
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "10px 14px",
                            borderRadius: 11,
                            border: "1px solid #dde3ee",
                            background: isFirstSlide ? "#f6f7fb" : "#fff",
                            color: isFirstSlide ? "#9ea9bc" : "#344158",
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: isFirstSlide ? "not-allowed" : "pointer",
                          }}
                        >
                          <ArrowLeft size={14} /> Previous Slide
                        </button>

                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: "#6b778d",
                          }}
                        >
                          Slide {slideIndex + 1} / {slides.length}
                        </span>

                        {!isLastSlide ? (
                          <button
                            type="button"
                            className="primary-btn"
                            onClick={() =>
                              setSlideIndex((prev) =>
                                Math.min(slides.length - 1, prev + 1)
                              )
                            }
                          >
                            Next Slide <ArrowRight size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSlideIndex(0)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "10px 14px",
                              borderRadius: 11,
                              border: "1px solid #dcd6fa",
                              background: "#f4f1ff",
                              color: "#5b41d4",
                              fontSize: 12,
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            <RotateCcw size={13} /> Restart Slides
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Interactive mini-activities preserved on Worked Example slide for Day 1 & Day 16 */}
                    {n === 1 && activeSlide.id.includes("worked-example") && (
                      <div className="lesson-card">
                        <div className="eyebrow">QUICK INTERACTIVE TRY</div>
                        <h2 style={{ marginTop: 8 }}>
                          Put the 6 analysis steps in order
                        </h2>
                        <p>
                          Click any step to swap it with the next item until it
                          reads Ask → Collect → Clean → Analyse → Visualise →
                          Decide.
                        </p>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(2,1fr)",
                            gap: 7,
                            marginTop: 12,
                          }}
                        >
                          {order.map((x, i) => (
                            <button
                              key={x}
                              type="button"
                              onClick={() => {
                                const next = [...order];
                                const target = (i + 1) % next.length;
                                [next[i], next[target]] = [
                                  next[target],
                                  next[i],
                                ];
                                setOrder(next);
                              }}
                              className="choice"
                              style={{ margin: 0, background: "#faf9ff" }}
                            >
                              <span className="letter">{i + 1}</span>
                              {x}
                              <ChevronRight
                                size={13}
                                style={{ marginLeft: "auto" }}
                              />
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="text-link"
                          style={{
                            border: 0,
                            background: "transparent",
                            marginTop: 11,
                          }}
                          onClick={() =>
                            setOrder([
                              "Ask",
                              "Collect",
                              "Clean",
                              "Analyse",
                              "Visualise",
                              "Decide",
                            ])
                          }
                        >
                          Show correct sequence
                        </button>
                      </div>
                    )}

                    {n === 16 && activeSlide.id.includes("worked-example") && (
                      <div className="lesson-card">
                        <div className="eyebrow">QUICK SQL CLAUSE BUILDER</div>
                        <h2 style={{ marginTop: 8 }}>
                          Build a query, one clause at a time
                        </h2>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 7,
                            marginTop: 12,
                          }}
                        >
                          {["SELECT", "WHERE", "ORDER BY", "LIMIT"].map(
                            (clause, i) => (
                              <button
                                key={clause}
                                type="button"
                                onClick={() =>
                                  setQueryStep(Math.max(queryStep, i + 1))
                                }
                                className="choice"
                                style={{
                                  margin: 0,
                                  background:
                                    i < queryStep ? "#f0edff" : "#fafbfc",
                                  color: i < queryStep ? "#7358e8" : "#78859a",
                                }}
                              >
                                <span className="letter">
                                  {i < queryStep ? <Check size={11} /> : i + 1}
                                </span>
                                {clause}
                              </button>
                            )
                          )}
                        </div>
                        <div className="chat-bubble" style={{ marginTop: 12 }}>
                          <code>
                            SELECT *{" "}
                            {queryStep > 1
                              ? "WHERE city = 'Hyderabad' "
                              : ""}
                            {queryStep > 2 ? "ORDER BY revenue DESC " : ""}
                            {queryStep > 3 ? "LIMIT 10" : ""}
                          </code>
                        </div>
                      </div>
                    )}

                    {/* End-of-Lesson State on Final Slide */}
                    {isLastSlide ? (
                      <div
                        className="lesson-card"
                        style={{
                          background: "#edf9f2",
                          borderColor: "#c6ebd5",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 14,
                        }}
                      >
                        <div style={{ maxWidth: 480 }}>
                          <div
                            className="eyebrow"
                            style={{
                              color: "#2b7e50",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                            }}
                          >
                            <CheckCircle2 size={13} /> END OF LESSON
                          </div>
                          <h3
                            style={{
                              margin: "6px 0 4px",
                              fontSize: 17,
                              color: "#1f5437",
                            }}
                          >
                            You&apos;ve completed all {slides.length} teaching
                            slides for Day {n}!
                          </h3>
                          <p
                            style={{
                              margin: 0,
                              fontSize: 12.5,
                              color: "#366c4e",
                              lineHeight: 1.6,
                            }}
                          >
                            {courseDay.kind === "boss"
                              ? `Next up: Take your 5-question Boss Quiz (+${maxQuizXp} XP).`
                              : `Next up: Complete your Practical Task (+${maxPracticeXp} XP) and 5-question quiz (+${maxQuizXp} XP).`}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() =>
                            setSection(
                              courseDay.kind === "boss" ? "Quiz" : "Practice"
                            )
                          }
                        >
                          {courseDay.kind === "boss"
                            ? "Start 5-Question Boss Quiz"
                            : "Continue to Practice & Task"}{" "}
                          <ArrowRight size={14} />
                        </button>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          gap: 10,
                          marginBottom: 18,
                        }}
                      >
                        <button
                          type="button"
                          style={{
                            border: "1px solid #dfe3ef",
                            background: "#fff",
                            color: "#4e5b73",
                            padding: "9px 14px",
                            borderRadius: 11,
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                          onClick={() =>
                            setSection(
                              courseDay.kind === "boss" ? "Quiz" : "Practice"
                            )
                          }
                        >
                          {courseDay.kind === "boss"
                            ? "Skip to Boss Quiz"
                            : "Skip to Practice & Task"}{" "}
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    )}
                  </>
                )}

                {/* STEP 2: PRACTICE & DAILY CHALLENGE */}
                {section === "Practice" && courseDay.kind !== "boss" && (
                  <div className="lesson-card">
                    <div className="eyebrow">
                      {courseDay.kind === "project"
                        ? `PROJECT BRIEF · +${maxPracticeXp} XP`
                        : `DAILY PRACTICE & TASK · +${maxPracticeXp} XP`}
                    </div>
                    <h2 style={{ marginTop: 8 }}>
                      {courseDay.kind === "project"
                        ? courseDay.title.replace("PROJECT: ", "")
                        : "Apply what you learned"}
                    </h2>
                    <p style={{ fontSize: 13, lineHeight: 1.75 }}>
                      {courseDay.task ||
                        courseDay.businessBrief ||
                        courseDay.quizFocus}
                    </p>

                    {courseDay.steps && (
                      <ul
                        style={{
                          fontSize: 13,
                          lineHeight: 1.75,
                          color: "#435166",
                        }}
                      >
                        {courseDay.steps
                          .split(/\s(?=\d+\.)/)
                          .map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                      </ul>
                    )}

                    {courseDay.deliverable && (
                      <p style={{ fontSize: 12.5 }}>
                        <b>Deliverable:</b> {courseDay.deliverable}
                      </p>
                    )}

                    <div
                      className="chat-bubble"
                      style={{ margin: "12px 0", fontSize: 12 }}
                    >
                      <b>Hint {hintIndex + 1} of 3:</b> {hints[hintIndex]}
                      <div style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="text-link"
                          style={{
                            border: 0,
                            background: "transparent",
                            padding: 0,
                          }}
                          onClick={() => setHintIndex((h) => (h + 1) % 3)}
                        >
                          <Lightbulb size={12} /> Next hint
                        </button>
                      </div>
                    </div>

                    <label
                      htmlFor="task-response"
                      className="field-label"
                      style={{ marginTop: 14 }}
                    >
                      Your response, notes, SQL/Python draft, or summary link
                    </label>
                    <textarea
                      id="task-response"
                      className="task-area"
                      style={{ minHeight: 130, fontSize: 12.5 }}
                      placeholder="Write your notes, answers, or project summary here…"
                      value={task}
                      onChange={(e) => setTask(e.target.value)}
                    />

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 10,
                        marginTop: 14,
                      }}
                    >
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={savingTask}
                        onClick={savePractice}
                      >
                        <Check size={14} />{" "}
                        {savingTask
                          ? "Saving..."
                          : `Save & Complete Task (+${maxPracticeXp} XP)`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSection("Quiz")}
                        style={{
                          border: "1px solid #d9ddf0",
                          background: "#fff",
                          color: "#4e38b8",
                          padding: "10px 14px",
                          borderRadius: 12,
                          fontSize: 12,
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        Take 5-Question Quiz <ArrowRight size={14} />
                      </button>
                    </div>

                    {taskSavedNotice && (
                      <div className="notice">{taskSavedNotice}</div>
                    )}
                    {taskError && (
                      <div
                        className="notice"
                        style={{ background: "#fff0ef", color: "#a54c4c" }}
                      >
                        {taskError}
                      </div>
                    )}

                    {dayProgress?.task_response?.trim() && (
                      <div
                        style={{
                          marginTop: 14,
                          padding: "12px 14px",
                          borderRadius: 12,
                          background:
                            dayProgress.review_status === "reviewed"
                              ? "#eef8f2"
                              : "#fff8ec",
                          border:
                            dayProgress.review_status === "reviewed"
                              ? "1px solid #cbe9d6"
                              : "1px solid #f4dfb9",
                          display: "grid",
                          gap: 5,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            color:
                              dayProgress.review_status === "reviewed"
                                ? "#246644"
                                : "#8c5917",
                          }}
                        >
                          {dayProgress.review_status === "reviewed"
                            ? "Mentor review status: Reviewed ✓"
                            : "Mentor review status: Pending review"}
                        </div>
                        {dayProgress.mentor_feedback ? (
                          <>
                            <div
                              style={{
                                fontSize: 12,
                                lineHeight: 1.6,
                                color:
                                  dayProgress.review_status === "reviewed"
                                    ? "#214e36"
                                    : "#6c4814",
                                whiteSpace: "pre-wrap",
                              }}
                            >
                              {dayProgress.mentor_feedback}
                            </div>
                            <div
                              style={{
                                fontSize: 10,
                                color: "#5e6d82",
                              }}
                            >
                              {dayProgress.reviewed_by || "Mentor"}
                              {dayProgress.reviewed_at
                                ? ` · ${new Date(
                                    dayProgress.reviewed_at
                                  ).toLocaleString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}`
                                : ""}
                            </div>
                          </>
                        ) : (
                          <div style={{ fontSize: 11.5, color: "#7f5b1e" }}>
                            Your saved response is queued for mentor review.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 3: SEPARATE 20-QUESTION QUIZ BANK -> 5 UNIQUE QUESTIONS PER STUDENT, AUTO-CHECKED & AUTO-SCORED */}
                {section === "Quiz" && (
                  <div className="lesson-card">
                    <div className="panel-title">
                      <div>
                        <div className="eyebrow" style={{ color: "#7358e8" }}>
                          AUTO-GRADED SESSION QUIZ · ATTEMPT #{attemptNumber}
                        </div>
                        <h2 style={{ marginTop: 6, marginBottom: 4 }}>
                          Your 5 Personalized Questions
                        </h2>
                      </div>
                      <span
                        style={{
                          background: "#f2efff",
                          color: "#5f45d4",
                          padding: "6px 10px",
                          borderRadius: 99,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        5 of {bankSize} bank questions · +{maxQuizXp} XP max
                      </span>
                    </div>

                    <p style={{ marginTop: 6 }}>
                      Each student receives a unique set of 5 questions from
                      this session&apos;s {bankSize}-question quiz bank. Submit
                      your answers to check every question and record your score
                      automatically.
                    </p>

                    {quizLoading ? (
                      <div
                        style={{
                          padding: "24px 0",
                          color: "#78859a",
                          fontSize: 13,
                        }}
                      >
                        Loading your 5 quiz questions…
                      </div>
                    ) : submission ? (
                      <div>
                        <div
                          style={{
                            borderRadius: 16,
                            padding: "16px 18px",
                            marginTop: 12,
                            marginBottom: 16,
                            background: submission.passed
                              ? "#eaf8f0"
                              : "#fff5e6",
                            border: submission.passed
                              ? "1px solid #c5ebd5"
                              : "1px solid #f7dcaf",
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 12,
                          }}
                        >
                          <div>
                            <div
                              style={{
                                fontSize: 11,
                                fontWeight: 800,
                                letterSpacing: 1,
                                textTransform: "uppercase",
                                color: submission.passed
                                  ? "#27794d"
                                  : "#9e6618",
                              }}
                            >
                              {submission.passed
                                ? "QUIZ PASSED · SCORE RECORDED"
                                : "QUIZ SCORED · KEEP PRACTICING"}
                            </div>
                            <div
                              style={{
                                fontSize: 24,
                                fontWeight: 800,
                                marginTop: 4,
                                color: "#1b273c",
                              }}
                            >
                              {submission.score} / {submission.total} correct (
                              {submission.percentage}%)
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: "#55647a",
                                marginTop: 2,
                              }}
                            >
                              +{submission.xpAwarded} XP awarded for this
                              attempt (pass mark: 3 / 5)
                            </div>
                            {submission.passed && !practiceDone && courseDay.kind !== "boss" && (
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: "#27794d",
                                  marginTop: 6,
                                }}
                              >
                                Next step: submit your practical task in Step 2 to complete Day {n} and unlock Day {n + 1}.
                              </div>
                            )}
                            {submission.passed && sessionCompleted && n < 90 && (
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: "#27794d",
                                  marginTop: 6,
                                }}
                              >
                                Day {n} complete! Day {n + 1} is now unlocked.
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => loadQuiz(true)}
                            style={{
                              border: "1px solid #d7dcf0",
                              background: "#fff",
                              color: "#4530a8",
                              padding: "10px 14px",
                              borderRadius: 12,
                              fontSize: 12,
                              fontWeight: 700,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <RefreshCw size={13} /> Try 5 new questions
                          </button>
                        </div>

                        {submission.results.map((r, idx) => (
                          <div
                            key={r.id}
                            style={{
                              border: r.isCorrect
                                ? "1px solid #cdebd9"
                                : "1px solid #f5c6c4",
                              background: r.isCorrect ? "#f7fcf9" : "#fff9f9",
                              borderRadius: 14,
                              padding: "14px 16px",
                              marginBottom: 12,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                                marginBottom: 6,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 800,
                                  color: "#6b788e",
                                }}
                              >
                                QUESTION {idx + 1} OF {submission.total}
                              </span>
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                  fontSize: 11,
                                  fontWeight: 800,
                                  color: r.isCorrect ? "#2a8052" : "#b34444",
                                }}
                              >
                                {r.isCorrect ? (
                                  <>
                                    <CheckCircle2 size={14} /> Correct
                                  </>
                                ) : (
                                  <>
                                    <XCircle size={14} /> Incorrect
                                  </>
                                )}
                              </span>
                            </div>

                            <div
                              style={{
                                fontSize: 13.5,
                                fontWeight: 700,
                                color: "#1d2a42",
                                marginBottom: 10,
                                lineHeight: 1.5,
                              }}
                            >
                              {r.q}
                            </div>

                            <div style={{ display: "grid", gap: 6 }}>
                              {r.o.map((opt, oi) => {
                                const isRight = oi === r.correctIndex;
                                const isPicked = oi === r.selectedIndex;
                                return (
                                  <div
                                    key={oi}
                                    className={`choice ${
                                      isRight
                                        ? "correct"
                                        : isPicked
                                        ? "wrong"
                                        : ""
                                    }`}
                                    style={{
                                      margin: 0,
                                      cursor: "default",
                                      fontSize: 12.5,
                                    }}
                                  >
                                    <span className="letter">
                                      {String.fromCharCode(65 + oi)}
                                    </span>
                                    <span style={{ flex: 1 }}>{opt}</span>
                                    {isRight && (
                                      <b
                                        style={{
                                          fontSize: 10,
                                          color: "#2b7e50",
                                        }}
                                      >
                                        Correct answer
                                      </b>
                                    )}
                                    {!isRight && isPicked && (
                                      <b
                                        style={{
                                          fontSize: 10,
                                          color: "#b34444",
                                        }}
                                      >
                                        Your pick
                                      </b>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            <div
                              style={{
                                marginTop: 10,
                                fontSize: 12,
                                lineHeight: 1.6,
                                color: "#44536a",
                                background: "rgba(255,255,255,0.85)",
                                padding: "9px 11px",
                                borderRadius: 9,
                              }}
                            >
                              <b>Explanation:</b> {r.explanation}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <form onSubmit={submitQuiz}>
                        <div style={{ marginTop: 12 }}>
                          {questions.map((item, idx) => (
                            <div
                              key={item.id}
                              style={{
                                border: "1px solid #e9edf4",
                                borderRadius: 14,
                                padding: "15px 16px",
                                marginBottom: 12,
                                background: "#fff",
                              }}
                            >
                              <div
                                style={{
                                  fontSize: 11,
                                  fontWeight: 800,
                                  color: "#7c899e",
                                  marginBottom: 6,
                                }}
                              >
                                QUESTION {idx + 1} OF {questions.length}
                              </div>
                              <div
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: 700,
                                  color: "#1b273c",
                                  marginBottom: 10,
                                  lineHeight: 1.55,
                                }}
                              >
                                {item.q}
                              </div>
                              <div style={{ display: "grid", gap: 6 }}>
                                {item.o.map((opt, oi) => {
                                  const selected = answers[item.id] === oi;
                                  return (
                                    <button
                                      key={oi}
                                      type="button"
                                      onClick={() => {
                                        setAnswers((prev) => ({
                                          ...prev,
                                          [item.id]: oi,
                                        }));
                                        setQuizError("");
                                      }}
                                      className={`choice ${
                                        selected ? "selected" : ""
                                      }`}
                                      style={{
                                        margin: 0,
                                        width: "100%",
                                        textAlign: "left",
                                        fontSize: 12.5,
                                      }}
                                    >
                                      <span className="letter">
                                        {String.fromCharCode(65 + oi)}
                                      </span>
                                      <span>{opt}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>

                        {quizError && (
                          <div
                            className="notice"
                            style={{
                              background: "#fff0ef",
                              color: "#a54c4c",
                              marginBottom: 12,
                            }}
                          >
                            {quizError}
                          </div>
                        )}

                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 12,
                            marginTop: 8,
                          }}
                        >
                          <span style={{ fontSize: 12, color: "#68768c" }}>
                            Answered {answeredCount} of {questions.length}{" "}
                            questions
                          </span>
                          <button
                            type="submit"
                            className="primary-btn"
                            disabled={
                              submittingQuiz ||
                              answeredCount < questions.length
                            }
                            style={{
                              opacity:
                                submittingQuiz ||
                                answeredCount < questions.length
                                  ? 0.55
                                  : 1,
                            }}
                          >
                            <Check size={14} />{" "}
                            {submittingQuiz
                              ? "Checking & Scoring..."
                              : "Submit & Auto-Score Quiz"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "8px 0 28px",
                  }}
                >
                  {n > 1 ? (
                    <Link className="text-link" href={`/day/${n - 1}`}>
                      <ArrowLeft size={13} /> Previous day (Day {n - 1})
                    </Link>
                  ) : (
                    <span />
                  )}
                  {n < 90 &&
                    (nextUnlocked ? (
                      <Link className="primary-btn" href={`/day/${n + 1}`}>
                        Continue to Day {n + 1} <ArrowRight size={14} />
                      </Link>
                    ) : (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: "#8994a7",
                          background: "#eef0f6",
                          padding: "8px 12px",
                          borderRadius: 10,
                        }}
                      >
                        <LockKeyhole size={13} /> Complete task &amp; quiz to
                        unlock Day {n + 1}
                      </span>
                    ))}
                </div>
              </section>

              {/* RIGHT SIDEBAR */}
              <aside className="lesson-aside">
                <div className="panel">
                  <div className="panel-title">
                    <h3>Session progress</h3>
                    <span>{pctDone}%</span>
                  </div>
                  <div className="progress-track" style={{ marginTop: 13 }}>
                    <div
                      className="progress-fill"
                      style={{ width: `${pctDone}%` }}
                    />
                  </div>
                  <div className="task-row">
                    <div className="task-check checked">
                      <Check />
                    </div>
                    <div className="task-copy">
                      <b>Read lesson &amp; example</b>
                      <span>Detailed text + worked walkthrough</span>
                    </div>
                  </div>
                  {courseDay.kind !== "boss" && (
                    <div className="task-row">
                      <div
                        className={`task-check ${
                          practiceDone ? "checked" : ""
                        }`}
                      >
                        {practiceDone && <Check />}
                      </div>
                      <div className="task-copy">
                        <b>Save daily practice</b>
                        <span>
                          {dayProgress?.practice_xp_earned ?? 0} /{" "}
                          {maxPracticeXp} XP earned
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="task-row">
                    <div className={`task-check ${quizDone ? "checked" : ""}`}>
                      {quizDone && <Check />}
                    </div>
                    <div className="task-copy">
                      <b>5-question quiz</b>
                      <span>
                        {submission
                          ? `Scored ${submission.score}/${submission.total} (${submission.percentage}%)`
                          : `${
                              dayProgress?.quiz_xp_earned ?? 0
                            } / ${maxQuizXp} XP`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-title">
                    <h3>
                      <span style={{ color: "#7358e8" }}>✦</span> Quick study tip
                    </h3>
                    <HelpCircle size={14} color="#919caf" />
                  </div>
                  <p
                    style={{
                      fontSize: 11.5,
                      color: "#69778d",
                      lineHeight: 1.65,
                      marginTop: 8,
                    }}
                  >
                    Read the worked example carefully before jumping to the quiz.
                    Your 5 questions are uniquely selected for your account from
                    this day&apos;s 20-question bank.
                  </p>
                </div>

                <div className="panel" style={{ background: "#fff8e9" }}>
                  <div className="eyebrow" style={{ color: "#bd8c35" }}>
                    SESSION REWARD
                  </div>
                  <div
                    style={{ fontSize: 20, fontWeight: 800, marginTop: 8 }}
                  >
                    {dayProgress?.xp_earned ?? 0} / {courseDay.xp} XP
                  </div>
                  <p
                    style={{
                      fontSize: 11,
                      color: "#7f7254",
                      margin: "6px 0 0",
                      lineHeight: 1.5,
                    }}
                  >
                    {courseDay.kind === "boss"
                      ? `Pass the Boss Quiz to earn up to ${courseDay.xp} XP.`
                      : `Up to ${maxPracticeXp} XP for practice + ${maxQuizXp} XP from the auto-graded quiz.`}
                  </p>
                </div>
              </aside>
            </div>
          </div>
        </main>
      </div>
    </PortalGate>
  );
}
