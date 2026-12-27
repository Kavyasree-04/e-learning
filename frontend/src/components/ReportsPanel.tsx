"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { parseReportRange } from "@/lib/reporting";

type ProjectSummary = { totalSubmissions: number; byStatus: Record<string, number>; versionsSubmittedInRange: number; reviewsInRange: number; reviewDecisionsInRange: Record<string, number> };
type LearnerReport = { learnerId: string; name: string; email: string; progress: { completedDays: number; remainingDays: number; completionPercentage: number; savedDaysInRange: number }; xp: { verifiedTotal: number; verifiedInRange: number }; quiz: { startedAttempts: number; submittedAttempts: number; averagePercentage: number | null }; projects: ProjectSummary };
type Report = {
  range: { from: string; to: string; timezone: "UTC" };
  role: "student" | "mentor";
  progress?: LearnerReport["progress"] & { lastSavedAt: string | null; completionDateNote: string };
  xp?: LearnerReport["xp"];
  quiz?: LearnerReport["quiz"] & { inProgressAttempts: number; abandonedAttempts: number; attempts: { id: string; day: number; status: string; score: number | null; total: number; percentage: number | null; started_at: string; submitted_at: string | null }[] };
  projects?: ProjectSummary;
  summary?: { assignedLearners: number; completedLearnerDays: number; totalLearnerDays: number; averageCompletionPercentage: number; verifiedXpTotal: number; verifiedXpInRange: number; quiz: LearnerReport["quiz"]; projects: ProjectSummary };
  learners?: LearnerReport[];
  completionDateNote?: string;
};

export default function ReportsPanel({ role }: { role: "student" | "mentor" }) {
  const [initial] = useState(() => {
    const parsed = parseReportRange(new URLSearchParams());
    return parsed.ok ? parsed.range : { from: "", to: "" };
  });
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async (start: string, end: string) => {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ from: start, to: end, role });
      const response = await fetch(`/api/reports?${query}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load reports.");
      if (data.role !== role) throw new Error("Report access was denied.");
      setReport(data as Report);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load reports."); }
    finally { setLoading(false); }
  }, [role]);
  useEffect(() => { if (initial.from && initial.to) void load(initial.from, initial.to); }, [initial.from, initial.to, load]);
  function submit(event: FormEvent) { event.preventDefault(); void load(from, to); }

  return <section className="panel" style={{ marginTop: 20 }} aria-labelledby={`reports-${role}`}>
    <div className="panel-title"><div><h2 id={`reports-${role}`} style={{ margin: 0 }}>Reports</h2><span style={{ display: "block", marginTop: 5 }}>Dates use UTC calendar days.</span></div>
      {report && <span>{report.range.from} to {report.range.to} UTC</span>}</div>
    <form onSubmit={submit} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end", margin: "14px 0" }}>
      <label style={{ flex: "1 1 150px" }}>From<input className="field" type="date" required value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label style={{ flex: "1 1 150px" }}>To<input className="field" type="date" required value={to} onChange={event => setTo(event.target.value)} /></label>
      <button className="primary-btn" type="submit" disabled={loading}>{loading ? "Loading…" : "Apply dates"}</button>
    </form>
    {error && <div className="notice" role="alert" style={{ background: "#fff0ef", color: "#a54c4c" }}>{error}<button className="text-link" onClick={() => void load(from, to)}>Retry</button></div>}
    {loading && <p role="status">Loading report…</p>}
    {!loading && !error && report && (role === "student" ? <StudentReport report={report} /> : <MentorReport report={report} />)}
  </section>;
}

function Cards({ items }: { items: Array<[string, string]> }) {
  return <div className="stats-grid">{items.map(([label, value]) => <div className="stat-card" key={label}><div className="stat-top"><span>{label}</span></div><div className="stat-value">{value}</div></div>)}</div>;
}

function ProjectBreakdown({ projects }: { projects: ProjectSummary }) {
  return <div className="panel" style={{ marginTop: 14 }}><div className="panel-title"><h3>Projects</h3><span>{projects.totalSubmissions} total</span></div>
    <p>Submitted: {projects.byStatus.submitted ?? 0} · Changes requested: {projects.byStatus.changes_requested ?? 0} · Approved: {projects.byStatus.approved ?? 0} · Rejected: {projects.byStatus.rejected ?? 0}</p>
    <p>Versions submitted in range: {projects.versionsSubmittedInRange} · Reviews in range: {projects.reviewsInRange}</p>
  </div>;
}

function StudentReport({ report }: { report: Report }) {
  const progress = report.progress!; const xp = report.xp!; const quiz = report.quiz!; const projects = report.projects!;
  return <>
    {!progress.completedDays && !progress.savedDaysInRange && !xp.verifiedTotal && !quiz.startedAttempts && !projects.totalSubmissions && <div className="notice" role="status">No learning, quiz, XP, or project activity is recorded for this report yet.</div>}
    <Cards items={[["Days completed", `${progress.completedDays} / 90`], ["Days remaining", String(progress.remainingDays)], ["Verified XP", xp.verifiedTotal.toLocaleString()], ["Quiz average", quiz.averagePercentage === null ? "No submitted quizzes" : `${quiz.averagePercentage}%`]]} />
    <p>Saved days during range: {progress.savedDaysInRange} · XP awarded during range: {xp.verifiedInRange.toLocaleString()} · Quiz attempts started: {quiz.startedAttempts} · Submitted in range: {quiz.submittedAttempts}. The quiz average uses submitted attempts in range and is weighted by question count.</p>
    <p style={{ fontSize: 12, color: "#78859a" }}>{progress.completionDateNote}</p>
    <ProjectBreakdown projects={projects} />
    <div style={{ overflowX: "auto", marginTop: 14 }}><table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", textAlign: "left" }}><thead><tr><th>Started (UTC)</th><th>Day</th><th>Status</th><th>Score</th><th>Result</th></tr></thead><tbody>
      {quiz.attempts.length ? quiz.attempts.map(attempt => <tr key={attempt.id}><td>{new Date(attempt.started_at).toISOString()}</td><td>{attempt.day}</td><td>{attempt.status.replaceAll("_", " ")}</td><td>{attempt.score === null ? "—" : `${attempt.score} / ${attempt.total}`}</td><td>{attempt.percentage === null ? "—" : `${attempt.percentage}%`}</td></tr>) : <tr><td colSpan={5}>No quiz attempts started in this date range.</td></tr>}
    </tbody></table></div>
  </>;
}

function MentorReport({ report }: { report: Report }) {
  const summary = report.summary!; const learners = report.learners ?? [];
  return <>
    {!learners.length && <div className="notice" role="status">No active assigned learners are available in this report.</div>}
    <Cards items={[["Assigned learners", String(summary.assignedLearners)], ["Roster completion", `${summary.averageCompletionPercentage}%`], ["Verified XP", summary.verifiedXpTotal.toLocaleString()], ["Quiz average", summary.quiz.averagePercentage === null ? "No submitted quizzes" : `${summary.quiz.averagePercentage}%`]]} />
    <p>Completed learner-days: {summary.completedLearnerDays} / {summary.totalLearnerDays} · XP awarded in range: {summary.verifiedXpInRange.toLocaleString()} · Quiz attempts in range: {summary.quiz.startedAttempts} started, {summary.quiz.submittedAttempts} submitted.</p>
    <p style={{ fontSize: 12, color: "#78859a" }}>{report.completionDateNote}</p>
    <ProjectBreakdown projects={summary.projects} />
    {!learners.length ? null : <div style={{ display: "grid", gap: 10, marginTop: 14 }}>{learners.map(learner => <article className="journey-card" key={learner.learnerId}>
      <div className="panel-title"><div><h3>{learner.name}</h3><span>{learner.email}</span></div><b>{learner.progress.completionPercentage}%</b></div>
      <p>Completed {learner.progress.completedDays} / 90 days · {learner.progress.remainingDays} remaining · {learner.xp.verifiedTotal.toLocaleString()} verified XP</p>
      <p>Quiz: {learner.quiz.startedAttempts} started, {learner.quiz.submittedAttempts} submitted, average {learner.quiz.averagePercentage === null ? "—" : `${learner.quiz.averagePercentage}%`}</p>
      <p>Projects: {learner.projects.totalSubmissions} · {learner.projects.byStatus.submitted} awaiting review · {learner.projects.byStatus.changes_requested} changes requested · {learner.projects.byStatus.approved} approved · {learner.projects.byStatus.rejected} rejected</p>
    </article>)}</div>}
  </>;
}
