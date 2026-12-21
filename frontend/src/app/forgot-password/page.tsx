"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Check, KeyRound, ShieldCheck } from "lucide-react";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [token, setToken] = useState("");
  const [role, setRole] = useState<"student" | "mentor">("student");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function verifyAccount(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await fetch("/api/auth/password-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, phone }),
      });
      const d = await r.json();
      if (!r.ok || !d.token) {
        setError(d.error || "Could not verify your account.");
        return;
      }
      setToken(d.token);
      setRole(d.role === "mentor" ? "mentor" : "student");
    } catch {
      setError("Network error while verifying your account.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 12) {
      setError("Password must be at least 12 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/auth/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.error || "Could not update your password.");
        return;
      }
      setDone(true);
    } catch {
      setError("Network error while updating your password.");
    } finally {
      setBusy(false);
    }
  }

  const loginHref = role === "mentor" ? "/mentor/login" : "/student/login";

  return (
    <main className="login-wrap">
      <section className="login-art">
        <Link className="brand" href="/">
          <span className="brand-mark">E</span>
          <span>
            <b>E-Learning Platform</b>
            <small className="brand-sub" style={{ display: "block" }}>
              LEARN WITHOUT LIMITS
            </small>
          </span>
        </Link>
        <div style={{ marginTop: "auto", marginBottom: "auto" }}>
          <div className="hero-tag">
            <ShieldCheck size={13} />
            ACCOUNT RECOVERY
          </div>
          <h1>
            Get back
            <br />
            to learning.
          </h1>
          <p>
            Verify your registered email and phone number to set a new password
            directly—no external email required.
          </p>
        </div>
      </section>

      <section className="login-card-wrap">
        {done ? (
          <div className="login-card">
            <div className="eyebrow">PASSWORD UPDATED</div>
            <h2>You’re all set.</h2>
            <p>
              Your password has been updated and previous sessions were signed
              out.
            </p>
            <div className="notice">
              <Check size={13} /> Password updated for {email.trim().toLowerCase()}.
            </div>
            <Link
              href={loginHref}
              className="login-submit"
              style={{
                marginTop: 20,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textDecoration: "none",
              }}
            >
              Continue to {role} sign in
            </Link>
          </div>
        ) : !token ? (
          <form className="login-card" onSubmit={verifyAccount}>
            <div className="eyebrow">PASSWORD RESET</div>
            <h2>Forgot your password?</h2>
            <p>
              Enter the email and phone number registered to your account to
              verify your identity and reset your password here.
            </p>
            <label className="field-label" htmlFor="reset-email">
              Email address
            </label>
            <input
              className="field"
              id="reset-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@yourdomain.com"
            />
            <label className="field-label" htmlFor="reset-phone">
              Phone number
            </label>
            <input
              className="field"
              id="reset-phone"
              type="tel"
              required
              minLength={7}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone used when you registered"
            />
            <button
              className="login-submit"
              style={{ marginTop: 20 }}
              type="submit"
              disabled={busy}
            >
              {busy ? "Verifying..." : "Verify & continue"} <ShieldCheck size={14} />
            </button>
            {error && (
              <div
                className="notice"
                style={{ background: "#fff0ef", color: "#a54c4c" }}
              >
                {error}
              </div>
            )}
            <Link href="/login" className="text-link" style={{ marginTop: 22 }}>
              <ArrowLeft size={13} /> Back to sign in
            </Link>
          </form>
        ) : (
          <form className="login-card" onSubmit={resetPassword}>
            <div className="eyebrow">STEP 2 · NEW PASSWORD</div>
            <h2>Choose a new password</h2>
            <p>
              Account verified for <b>{email.trim().toLowerCase()}</b>. Set a new
              password of at least 12 characters.
            </p>
            <div className="notice" style={{ marginBottom: 14 }}>
              <Check size={13} /> Email and phone verified.
            </div>
            <label className="field-label" htmlFor="new-password">
              New password
            </label>
            <input
              className="field"
              id="new-password"
              type="password"
              minLength={12}
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 12 characters"
            />
            <label className="field-label" htmlFor="confirm-password">
              Confirm new password
            </label>
            <input
              className="field"
              id="confirm-password"
              type="password"
              minLength={12}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your new password"
            />
            <button
              className="login-submit"
              style={{ marginTop: 20 }}
              type="submit"
              disabled={busy}
            >
              {busy ? "Updating..." : "Update password"} <KeyRound size={14} />
            </button>
            {error && (
              <div
                className="notice"
                style={{ background: "#fff0ef", color: "#a54c4c" }}
              >
                {error}
              </div>
            )}
            <button
              type="button"
              className="text-link"
              style={{
                marginTop: 18,
                background: "none",
                border: 0,
                padding: 0,
                cursor: "pointer",
              }}
              onClick={() => {
                setToken("");
                setPassword("");
                setConfirmPassword("");
                setError("");
              }}
            >
              <ArrowLeft size={13} /> Use a different email or phone
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
