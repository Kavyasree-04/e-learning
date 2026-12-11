"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export default function StudentRequestAccessPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullName, email, phone, password }),
      });
      const data = await response.json();
      if (!response.ok) setError(data.error || "Registration is temporarily unavailable.");
      else setMessage(data.message || "Your request was submitted for company administrator review.");
    } catch {
      setError("Registration is temporarily unavailable. Try again later.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-wrap">
      <section className="login-art">
        <Link className="brand" href="/student/login">
          <span className="brand-mark">E</span><span><b>E-Learning Platform</b><small className="brand-sub" style={{ display: "block" }}>STUDENT ACCESS</small></span>
        </Link>
        <div style={{ marginTop: "auto", marginBottom: "auto" }}>
          <div className="hero-tag">PRIVATE COMPANY LMS</div>
          <h1>Start your<br />learning journey.</h1>
          <p>Your account will be available after company administrator review.</p>
        </div>
      </section>
      <section className="login-card-wrap">
        <form className="login-card" onSubmit={submit}>
          <div className="eyebrow">STUDENT ACCESS</div>
          <h2>Request an account</h2>
          <p>Submit your details for review. Email verification and company approval are separate steps.</p>
          <label className="field-label" htmlFor="fullName">Full name</label>
          <input className="field" id="fullName" autoComplete="name" maxLength={100} required value={fullName} onChange={e => setFullName(e.target.value)} />
          <label className="field-label" htmlFor="email">Email address</label>
          <input className="field" id="email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)} />
          <label className="field-label" htmlFor="phone">Phone number, including country code</label>
          <input className="field" id="phone" type="tel" autoComplete="tel" placeholder="+1 555 123 4567" required value={phone} onChange={e => setPhone(e.target.value)} />
          <label className="field-label" htmlFor="password">Password</label>
          <input className="field" id="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} />
          <label className="field-label" htmlFor="confirmPassword">Confirm password</label>
          <input className="field" id="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />
          <button className="login-submit" type="submit" disabled={submitting}>{submitting ? "Submitting…" : "Submit registration request"}</button>
          {message && <div className="notice" role="status" style={{ marginTop: 12 }}><ShieldCheck size={14} /> {message}</div>}
          {error && <div className="notice" role="alert" style={{ marginTop: 12, background: "#fff0ef", color: "#a54c4c" }}>{error}</div>}
          <Link href="/student/login" className="text-link" style={{ marginTop: 20 }}><ArrowLeft size={13} /> Back to student sign in</Link>
        </form>
      </section>
    </main>
  );
}
