"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Check, Send } from "lucide-react";

type SessionUser = { name: string; email: string; role: "student" | "mentor" } | null;
type Registration = { name: string; slug: string; status: "pending" | "approved" | "suspended"; submitted_at: string };

export default function OrganizationRegistrationPage() {
  const [user, setUser] = useState<SessionUser>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loadingRegistrations, setLoadingRegistrations] = useState(true);
  const [registrationError, setRegistrationError] = useState("");

  async function loadRegistrations() {
    setLoadingRegistrations(true);
    setRegistrationError("");
    try {
      const response = await fetch("/api/organizations/registrations", { cache: "no-store" });
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.registrations)) {
        setRegistrationError(data.error || "Could not load your organization requests.");
        return;
      }
      setRegistrations(data.registrations);
    } catch {
      setRegistrationError("Could not load your organization requests. Please try again.");
    } finally {
      setLoadingRegistrations(false);
    }
  }

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (!data.user) {
          window.location.replace("/login");
          return;
        }
        setUser(data.user);
        setCheckingSession(false);
        void loadRegistrations();
      })
      .catch(() => window.location.replace("/login"));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/organizations/registrations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, slug }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Could not submit your organization request.");
        return;
      }
      setSubmitted(true);
      await loadRegistrations();
    } catch {
      setError("Could not submit your organization request. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (checkingSession || !user) {
    return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>Checking your sign-in…</main>;
  }

  return (
    <main className="login-wrap">
      <section className="login-art">
        <Link className="brand" href="/"><span className="brand-mark">E</span><span><b>E-Learning Platform</b><small className="brand-sub" style={{ display: "block" }}>ORGANIZATION REQUEST</small></span></Link>
        <div style={{ marginTop: "auto", marginBottom: "auto" }}>
          <div className="hero-tag">ORGANIZATION REGISTRATION</div>
          <h1>Bring your<br />team together.</h1>
          <p>Submit an organization request for external review. Requests remain pending until an authorized platform process reviews them.</p>
        </div>
      </section>
      <section className="login-card-wrap">
        <form className="login-card" onSubmit={submit}>
          <div className="eyebrow">SIGNED IN AS {user.role.toUpperCase()}</div>
          <h2>Request an organization</h2>
          <p>Your account will be recorded as the requester. This does not create a membership or owner role.</p>
          <label className="field-label" htmlFor="organization-name">Organization name</label>
          <input className="field" id="organization-name" required minLength={2} maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
          <label className="field-label" htmlFor="organization-slug">Organization slug</label>
          <input className="field" id="organization-slug" required maxLength={100} pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*" value={slug} onChange={(event) => setSlug(event.target.value)} aria-describedby="slug-help" />
          <small id="slug-help" style={{ display: "block", color: "#78859a", marginTop: 5 }}>Letters, numbers, and single hyphens. Uppercase letters are normalized.</small>
          <button className="login-submit" type="submit" style={{ marginTop: 18 }} disabled={saving || submitted}>{saving ? "Submitting…" : submitted ? "Request submitted" : "Submit request"} {submitted ? <Check size={14} /> : <Send size={14} />}</button>
          {submitted && <div className="notice"><Check size={13} /> Your organization request is pending review.</div>}
          {error && <div className="notice" role="alert" style={{ background: "#fff0ef", color: "#a54c4c" }}>{error}</div>}
          <section aria-labelledby="registration-status-heading" style={{ marginTop: 28, borderTop: "1px solid #e9edf4", paddingTop: 20 }}>
            <div className="eyebrow">YOUR REQUESTS</div>
            <h3 id="registration-status-heading" style={{ margin: "6px 0 12px" }}>Registration status</h3>
            {loadingRegistrations ? <p role="status">Loading your organization requests…</p> : registrationError ? <div className="notice" role="alert" style={{ background: "#fff0ef", color: "#a54c4c" }}>{registrationError}<button type="button" className="text-link" onClick={() => void loadRegistrations()}>Retry</button></div> : registrations.length === 0 ? <p>No organization requests yet.</p> : <div style={{ display: "grid", gap: 10 }}>
              {registrations.map((registration) => <article key={`${registration.slug}-${registration.submitted_at}`} style={{ border: "1px solid #e9edf4", borderRadius: 10, padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                  <b>{registration.name}</b>
                  <span className="date-chip">{registration.status === "pending" ? "Pending" : registration.status === "approved" ? "Approved" : "Suspended"}</span>
                </div>
                <div style={{ color: "#78859a", fontSize: 12, marginTop: 5 }}>{registration.slug}</div>
                <div style={{ color: "#78859a", fontSize: 11, marginTop: 7 }}>Submitted {new Date(registration.submitted_at).toLocaleString()}</div>
              </article>)}
            </div>}
          </section>
          <Link href="/" className="text-link" style={{ marginTop: 18 }}><ArrowLeft size={13} /> Back to the LMS</Link>
        </form>
      </section>
    </main>
  );
}
