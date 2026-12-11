"use client";

import { useEffect, useState } from "react";

type Registration = {
  registrationId: string;
  fullName: string;
  email: string;
  phone: string | null;
  emailVerifiedAt: string | null;
  submittedAt: string;
};

export default function StudentRegistrationReview() {
  const [rows, setRows] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/student-registrations", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Registration requests could not be loaded.");
      setRows(data.registrations || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Registration requests could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function decide(registrationId: string, decision: "approved" | "rejected") {
    setBusy(registrationId);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/student-registrations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ registrationId, decision }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The decision could not be saved.");
      setNotice(decision === "approved" ? "Student approved and company access activated." : "Registration rejected.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The decision could not be saved.");
    } finally {
      setBusy(null);
    }
  }

  return <section className="panel" aria-labelledby="registration-heading">
    <div className="panel-title"><div><h2 id="registration-heading">Student registration requests</h2><span>Review company access requests</span></div></div>
    {notice && <p role="status" className="notice">{notice}</p>}
    {error && <p role="alert" className="notice" style={{ background: "#fff0ef", color: "#a54c4c" }}>{error}</p>}
    {loading ? <p aria-live="polite">Loading registration requests…</p>
      : rows.length === 0 ? <p>No pending student requests.</p>
        : <div style={{ display: "grid", gap: 12, marginTop: 16 }}>{rows.map(row => <article key={row.registrationId} style={{ border: "1px solid #e6e9ef", borderRadius: 12, padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <div><h3 style={{ margin: 0 }}>{row.fullName}</h3><p style={{ margin: "6px 0" }}>{row.email} · {row.phone || "No phone"}</p>
              <small>Submitted {new Date(row.submittedAt).toLocaleString()} · Email {row.emailVerifiedAt ? "verified" : "not verified"}</small></div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button className="login-submit" disabled={busy !== null} onClick={() => void decide(row.registrationId, "approved")}>{busy === row.registrationId ? "Saving…" : "Approve"}</button>
              <button className="login-submit" disabled={busy !== null} onClick={() => void decide(row.registrationId, "rejected")} style={{ background: "#fff0ef", color: "#a54c4c" }}>Reject</button>
            </div>
          </div>
        </article>)}</div>}
  </section>;
}
