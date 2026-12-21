"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { CalendarDays, RefreshCw, Send } from "lucide-react";
import { getLocalTimeCandidates, localDateTimeForInstant, SESSION_DURATIONS } from "@/lib/scheduling";

type Role = "student" | "mentor";
type Assignment = { assignmentId: string; learnerName: string };
type Session = {
  id: string; assignmentId: string; mentorName?: string; learnerName?: string;
  startsAt: string; endsAt: string; durationMinutes: number; timeZone: string;
  meetingUrl: string | null; status: "scheduled" | "cancelled" | "completed";
};
type SessionsResponse = { sessions: Session[]; assignments: Assignment[] };

function displayTime(session: Session): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: session.timeZone, year: "numeric", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(new Date(session.startsAt));
  } catch {
    return new Date(session.startsAt).toLocaleString();
  }
}

function defaultLocalTime(timeZone: string): string {
  return localDateTimeForInstant(new Date(Date.now() + 60 * 60 * 1000).toISOString(), timeZone);
}

export default function SessionsPanel({ role }: { role: Role }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Session | null>(null);
  const [assignmentId, setAssignmentId] = useState("");
  const [localStart, setLocalStart] = useState("");
  const [timeZone, setTimeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [utcOffset, setUtcOffset] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [meetingUrl, setMeetingUrl] = useState("");

  const localCandidates = useMemo(() => localStart && timeZone ? getLocalTimeCandidates(localStart, timeZone) : null, [localStart, timeZone]);

  async function refresh(showSpinner = false) {
    if (showSpinner) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/sessions", { cache: "no-store" });
      const data = await response.json() as SessionsResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not load sessions.");
      setSessions(data.sessions);
      setAssignments(data.assignments);
      if (!assignmentId && data.assignments.length) setAssignmentId(data.assignments[0].assignmentId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load sessions.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void refresh(true); }, []);

  function beginCreate() {
    setEditing(null);
    setAssignmentId(assignments[0]?.assignmentId ?? "");
    setLocalStart(defaultLocalTime(timeZone));
    setUtcOffset("");
    setDurationMinutes(30);
    setMeetingUrl("");
    setError(""); setNotice(""); setShowForm(true);
  }

  function beginReschedule(session: Session) {
    setEditing(session);
    setAssignmentId(session.assignmentId);
    setTimeZone(session.timeZone);
    const local = localDateTimeForInstant(session.startsAt, session.timeZone);
    setLocalStart(local);
    const possible = getLocalTimeCandidates(local, session.timeZone);
    setUtcOffset(possible.ok && possible.candidates.length > 1
      ? possible.candidates.find((candidate) => candidate.instant === new Date(session.startsAt).toISOString())?.offset ?? ""
      : "");
    setDurationMinutes(session.durationMinutes);
    setMeetingUrl(session.meetingUrl ?? "");
    setError(""); setNotice(""); setShowForm(true);
  }

  function stopEditing() { setShowForm(false); setEditing(null); setError(""); }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(""); setNotice("");
    const payload = {
      ...(editing ? { action: "reschedule" } : { assignmentId }),
      localStart, timeZone, ...(utcOffset ? { utcOffset } : {}), durationMinutes,
      meetingUrl: meetingUrl.trim() || null,
    };
    try {
      const response = await fetch(editing ? `/api/sessions/${editing.id}` : "/api/sessions", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Session could not be saved.");
      setNotice(editing ? "Session rescheduled." : "Session scheduled.");
      setShowForm(false); setEditing(null);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Session could not be saved."); }
    finally { setSaving(false); }
  }

  async function changeStatus(session: Session, action: "cancel" | "complete") {
    if (saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/sessions/${session.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Session could not be updated.");
      setNotice(action === "cancel" ? "Session cancelled." : "Session marked completed.");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Session could not be updated."); }
    finally { setSaving(false); }
  }

  const upcoming = sessions.filter((session) => session.status === "scheduled" && new Date(session.endsAt).getTime() >= Date.now())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const history = sessions.filter((session) => !upcoming.includes(session))
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

  function renderSession(session: Session) {
    const ended = new Date(session.endsAt).getTime() <= Date.now();
    return <article className="session-card" key={session.id}>
      <div className="session-card-head"><div><b>{role === "mentor" ? session.learnerName : session.mentorName}</b><time>{displayTime(session)}</time></div><span className={`session-status ${session.status}`}>{session.status}</span></div>
      <div className="session-meta">{session.durationMinutes} minutes <span>·</span> {session.timeZone}</div>
      {session.meetingUrl && <a className="session-link" href={session.meetingUrl} target="_blank" rel="noreferrer">Open meeting link</a>}
      {role === "mentor" && session.status === "scheduled" && <div className="session-actions">
        <button type="button" className="session-secondary" disabled={saving} onClick={() => beginReschedule(session)}>Reschedule</button>
        <button type="button" className="session-secondary" disabled={saving} onClick={() => void changeStatus(session, "cancel")}>Cancel</button>
        {ended && <button type="button" className="session-secondary" disabled={saving} onClick={() => void changeStatus(session, "complete")}>Mark completed</button>}
      </div>}
    </article>;
  }

  return <section className="panel sessions-panel" id="sessions">
    <div className="panel-title"><div><h3><CalendarDays size={15} style={{ verticalAlign: "-3px", marginRight: 6 }} />Sessions</h3><span className="sessions-subtitle">Times are shown in each session’s time zone.</span></div><div className="sessions-tools"><button type="button" className="sessions-refresh" onClick={() => void refresh(true)} disabled={loading}><RefreshCw size={13} /> Refresh</button>{role === "mentor" && <button type="button" className="primary-btn" onClick={beginCreate}>Schedule session</button>}</div></div>
    {error && <p className="sessions-alert error" role="alert">{error}</p>}{notice && <p className="sessions-alert" role="status">{notice}</p>}
    {role === "mentor" && showForm && <form className="session-form" onSubmit={save}>
      <div className="session-form-title"><b>{editing ? "Reschedule session" : "Schedule a session"}</b><button type="button" className="session-secondary" onClick={stopEditing}>Close</button></div>
      {!editing && <label>Assigned learner<select required value={assignmentId} onChange={(event) => setAssignmentId(event.target.value)}><option value="">Choose a learner</option>{assignments.map((item) => <option key={item.assignmentId} value={item.assignmentId}>{item.learnerName}</option>)}</select></label>}
      {!editing && !assignments.length && <p className="sessions-muted">There are no active assigned learners to schedule.</p>}
      <div className="session-form-grid">
        <label>Date and time<input required type="datetime-local" value={localStart} onChange={(event) => { setLocalStart(event.target.value); setUtcOffset(""); }} /></label>
        <label>IANA time zone<input required value={timeZone} maxLength={100} placeholder="America/New_York" onChange={(event) => { setTimeZone(event.target.value); setUtcOffset(""); }} /></label>
        <label>Duration<select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}>{SESSION_DURATIONS.map((duration) => <option key={duration} value={duration}>{duration} minutes</option>)}</select></label>
        <label>Meeting link (optional)<input type="url" value={meetingUrl} maxLength={2048} placeholder="https://…" onChange={(event) => setMeetingUrl(event.target.value)} /></label>
      </div>
      {localCandidates && !localCandidates.ok && <p className="sessions-alert error" role="status">{localCandidates.error === "invalid_timezone" ? "Enter a valid IANA time zone." : localCandidates.error === "nonexistent_local_time" ? "This local time does not exist because of a clock change." : "Enter a valid date and time."}</p>}
      {localCandidates?.ok && localCandidates.candidates.length > 1 && <label className="session-offset">This time occurs twice. Choose the intended offset<select required value={utcOffset} onChange={(event) => setUtcOffset(event.target.value)}><option value="">Choose offset</option>{localCandidates.candidates.map((candidate) => <option key={candidate.instant} value={candidate.offset}>{candidate.offset} · {new Date(candidate.instant).toLocaleString()}</option>)}</select></label>}
      <div className="session-form-actions"><button className="primary-btn" disabled={saving || (!editing && !assignmentId)}>{saving ? "Saving…" : editing ? "Save reschedule" : "Create session"}<Send size={13}/></button></div>
    </form>}
    {loading ? <div className="sessions-empty" role="status">Loading sessions…</div> : !sessions.length ? <div className="sessions-empty">No sessions scheduled yet.</div> : <>
      <h4 className="sessions-group-title">Upcoming</h4>{upcoming.length ? <div className="sessions-list">{upcoming.map(renderSession)}</div> : <p className="sessions-muted">No upcoming sessions.</p>}
      <h4 className="sessions-group-title">History</h4>{history.length ? <div className="sessions-list">{history.map(renderSession)}</div> : <p className="sessions-muted">No session history yet.</p>}
    </>}
  </section>;
}
