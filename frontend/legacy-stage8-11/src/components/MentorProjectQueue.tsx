"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink } from "lucide-react";

type Submission = { submission_id: string; project_day: number; status: string; learner_name: string; learner_email: string; version_id: string; version_number: number; title: string; description: string; github_url: string; demo_url: string | null; submitted_at: string; reviews: { id: string; decision: string; comments: string; createdAt: string; mentorName: string }[] };

export default function MentorProjectQueue() {
  const [items, setItems] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const refresh = useCallback(async () => {
    const response = await fetch("/api/mentor/projects", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load assigned project reviews.");
    setItems(data.submissions as Submission[]);
  }, []);
  useEffect(() => { refresh().catch(e => setError(e.message)).finally(() => setLoading(false)); }, [refresh]);
  async function review(item: Submission) {
    setSaving(item.submission_id); setError(""); setMessage("");
    try {
      const response = await fetch("/api/mentor/projects", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ submissionId: item.submission_id, decision: decisions[item.submission_id] || "changes_requested", comments: comments[item.submission_id] || "" }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save review.");
      setComments(current => ({ ...current, [item.submission_id]: "" }));
      await refresh();
      setMessage("Review saved and linked to this submission version.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save review."); }
    finally { setSaving(null); }
  }
  return <section className="panel" style={{ marginTop: 18 }}><div className="panel-title"><div><h3>Project review queue</h3><span style={{ display: "block", marginTop: 4 }}>Only submissions from assigned learners appear here.</span></div><span>{items.filter(item => item.status === "submitted").length} TO REVIEW</span></div>
    {message && <div className="notice" role="status">{message}</div>}
    {loading ? <p role="status">Loading review queue…</p> : items.length === 0 ? <p>{error || "No assigned submissions are available. Project assignments must be provisioned before a mentor can see learner projects."}</p> : items.map(item => <article className="journey-card" key={`${item.submission_id}-${item.version_id}`} style={{ marginTop: 12 }}>
      <div className="panel-title"><div><h3>{item.title}</h3><span>{item.learner_name} · {item.learner_email} · Day {item.project_day} · Version {item.version_number}</span></div><b>{item.status.replaceAll("_", " ")}</b></div>
      <p>{item.description}</p><div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><a className="text-link" href={item.github_url} target="_blank" rel="noreferrer">GitHub <ExternalLink size={12}/></a>{item.demo_url && <a className="text-link" href={item.demo_url} target="_blank" rel="noreferrer">Live demo <ExternalLink size={12}/></a>}</div>
      {item.reviews.map(review => <div className="notice" key={review.id}><b>{review.decision.replaceAll("_", " ")}</b> · {review.mentorName}<p>{review.comments}</p></div>)}
      {item.status === "submitted" && <div style={{ display: "grid", gap: 8, marginTop: 12 }}><label>Decision<select className="field" value={decisions[item.submission_id] || "changes_requested"} onChange={event => setDecisions(current => ({ ...current, [item.submission_id]: event.target.value }))}><option value="approved">Approved</option><option value="changes_requested">Changes requested</option><option value="rejected">Rejected</option></select></label><label>Feedback<textarea className="task-area" required maxLength={5000} value={comments[item.submission_id] || ""} onChange={event => setComments(current => ({ ...current, [item.submission_id]: event.target.value }))} /></label><button className="primary-btn" disabled={saving !== null || !(comments[item.submission_id] || "").trim()} onClick={() => review(item)}>{saving === item.submission_id ? "Saving…" : "Save review"} <Check size={14}/></button></div>}
    </article>)}
    {error && items.length > 0 && <p role="alert" style={{ color: "#a54c4c" }}>{error}</p>}
  </section>;
}
