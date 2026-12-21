"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, FolderKanban } from "lucide-react";

type Review = { id: string; decision: string; comments: string; createdAt: string; mentorName: string };
type Version = { id: string; version: number; title: string; description: string; githubUrl: string; demoUrl: string | null; submittedAt: string; reviews: Review[] };
type Project = { id: string; day: number; title: string; week: number; world: string; description: string; requirements: string; deliverable: string; submission: null | { id: string; status: string; currentVersion: number; versions: Version[] } };

export default function ProjectWorkspace({ portfolio = false }: { portfolio?: boolean }) {
  const [items, setItems] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    const response = await fetch("/api/projects", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load projects.");
    setItems(data.projects as Project[]);
  }, []);
  useEffect(() => { refresh().catch((e) => setError(e instanceof Error ? e.message : "Could not load projects.")).finally(() => setLoading(false)); }, [refresh]);

  async function submit(event: React.FormEvent<HTMLFormElement>, project: Project) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(project.id); setError(""); setMessage("");
    try {
      const response = await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: project.id, title: form.get("title"), description: form.get("description"), githubUrl: form.get("githubUrl"), demoUrl: form.get("demoUrl") }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not submit project.");
      setMessage("Project submitted. Your version history is saved.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not submit project."); }
    finally { setSaving(null); }
  }

  if (loading) return <div className="panel" role="status">Loading projects…</div>;
  if (error && !items.length) return <div className="panel"><p role="alert">{error}</p><button className="primary-btn" onClick={() => { setLoading(true); refresh().catch(e => setError(e.message)).finally(() => setLoading(false)); }}>Retry</button></div>;
  const submitted = items.filter(project => project.submission);
  if (portfolio) return <>
    <div className="welcome-row"><div><div className="eyebrow">YOUR ANALYST PROFILE</div><h1>A story worth sharing.</h1><p>Your portfolio and mentor feedback update with each project version.</p></div><div className="date-chip">{submitted.length} submitted</div></div>
    {!submitted.length && <div className="hero-card" style={{ minHeight: 160, marginBottom: 17, background: "#e9e4ff" }}><div className="hero-copy"><h2>Your portfolio starts with a project.</h2><p>Submit a project with its GitHub repository to see it here.</p><Link className="primary-btn" href="/?tab=projects">Open projects <ArrowRight /></Link></div></div>}
    <div className="journey-grid">{submitted.map(project => <ProjectCard key={project.id} project={project} />)}</div>
  </>;
  return <>
    <div className="welcome-row"><div><div className="eyebrow">PROJECT STUDIO</div><h1>Make your work visible.</h1><p>Submit a project repository and receive feedback from your assigned mentor.</p></div></div>
    {message && <div className="notice" role="status">{message}</div>}{error && <div className="notice" role="alert" style={{ background: "#fff0ef", color: "#a54c4c" }}>{error}</div>}
    <div className="journey-grid">{items.map(project => {
      const latest = project.submission?.versions[0];
      const canResubmit = project.submission?.status === "changes_requested";
      return <article className="journey-card" key={project.id}>
        <div className="journey-card-top"><div className="world-icon"><FolderKanban /></div><div style={{ flex: 1 }}><h3>{project.title}</h3><span>Day {project.day} · Week {project.week} · {project.world}</span></div></div>
        <p>{project.description}</p><p><b>Deliverable:</b> {project.deliverable}</p>
        {project.submission && <div className="notice">Status: <b>{project.submission.status.replaceAll("_", " ")}</b> · {project.submission.versions.length} version(s)</div>}
        {project.submission?.versions.map(version => <div className="panel" key={version.id} style={{ marginTop: 10 }}>
          <b>Version {version.version}: {version.title}</b><p>{version.description}</p>
          <a className="text-link" href={version.githubUrl} target="_blank" rel="noreferrer">GitHub repository <ArrowRight size={12}/></a>{version.demoUrl && <a className="text-link" href={version.demoUrl} target="_blank" rel="noreferrer">Live demo <ArrowRight size={12}/></a>}
          {version.reviews.map(review => <div className="notice" key={review.id}><b>{review.decision.replaceAll("_", " ")}</b> · {review.mentorName}<p>{review.comments}</p><small>{new Date(review.createdAt).toLocaleString()}</small></div>)}
        </div>)}
        {(!project.submission || canResubmit) ? <form onSubmit={event => submit(event, project)} style={{ display: "grid", gap: 9, marginTop: 12 }}>
          <label>Project title<input className="field" name="title" required maxLength={160} defaultValue={canResubmit ? latest?.title : project.title} /></label>
          <label>Description<textarea className="task-area" name="description" required maxLength={10000} defaultValue={canResubmit ? latest?.description : ""} /></label>
          <label>GitHub repository URL<input className="field" type="url" name="githubUrl" required placeholder="https://github.com/owner/repository" defaultValue={canResubmit ? latest?.githubUrl : ""} /></label>
          <label>Live demo URL (optional)<input className="field" type="url" name="demoUrl" placeholder="https://example.com" defaultValue={canResubmit ? latest?.demoUrl ?? "" : ""} /></label>
          <button className="primary-btn" disabled={saving !== null}>{saving === project.id ? "Saving…" : canResubmit ? "Resubmit project" : "Submit project"} <ArrowRight size={14}/></button>
        </form> : <p>Your project is locked after review. Previous versions and feedback remain available.</p>}
        <Link className="text-link" href={`/day/${project.day}`}>Open project lesson <ArrowRight size={12}/></Link>
      </article>;
    })}</div>
  </>;
}

function ProjectCard({ project }: { project: Project }) {
  return <article className="journey-card"><h3>{project.title}</h3><p>{project.submission?.status.replaceAll("_", " ")} · {project.submission?.versions.length} version(s)</p>
    {project.submission?.versions.map(version => <div className="panel" key={version.id}><b>Version {version.version}: {version.title}</b><p>{version.description}</p><a className="text-link" href={version.githubUrl} target="_blank" rel="noreferrer">Repository</a>{version.demoUrl && <a className="text-link" href={version.demoUrl} target="_blank" rel="noreferrer">Live demo</a>}{version.reviews.map(review => <div className="notice" key={review.id}><b>{review.decision.replaceAll("_", " ")}</b><p>{review.comments}</p></div>)}</div>)}
    <Link className="text-link" href={`/?tab=projects`}>View submission <ArrowRight size={12}/></Link></article>;
}
