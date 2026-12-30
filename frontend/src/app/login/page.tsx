"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

export default function Login() {
  const router = useRouter();
  const [role, setRole] = useState<"student" | "mentor">("student");
  useEffect(() => {
    setRole(
      new URLSearchParams(location.search).get("role") === "mentor"
        ? "mentor"
        : "student",
    );
  }, []);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function enter(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setMessage("");
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, phone, password, role }),
      });

      let data: { error?: unknown } | null = null;
      try {
        const raw = await response.text();
        if (raw.trim()) {
          data = JSON.parse(raw) as { error?: unknown };
        }
      } catch {
        data = null;
      }

      if (!response.ok) {
        const errText =
          typeof data?.error === "string" && data.error.trim()
            ? data.error
            : response.status >= 500
              ? "Sign-in is temporarily unavailable. Please try again."
              : "Sign-in failed.";
        setMessage(errText);
        return;
      }

      if (!data) {
        setMessage("Sign-in is temporarily unavailable. Please try again.");
        return;
      }

      router.push(role === "mentor" ? "/mentor" : "/");
    } catch {
      setMessage(
        "Unable to reach the sign-in service. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-wrap">
      <section className="login-art">
        <a
          className="brand"
          href="/"
          style={{ padding: 0, color: "white", marginBottom: 16 }}
        >
          <div className="brand-mark">E</div>
          <div>
            <div className="brand-name">E-Learning Platform</div>
            <div className="brand-sub">LEARN WITHOUT LIMITS</div>
          </div>
        </a>
        <div style={{ marginBottom: 0 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              background: "#ffffff",
              borderRadius: 10,
              padding: "8px 12px",
            }}
          >
            <img
              src="/vrpi-logo.png"
              alt="VRPI Tech Solutions"
              style={{
                display: "block",
                height: 54,
                width: "auto",
                maxWidth: "100%",
                objectFit: "contain",
              }}
            />
          </div>
        </div>
        <div style={{ marginTop: "clamp(28px, 4vh, 44px)", marginBottom: "auto" }}>
          <div className="hero-tag">
            <Sparkles size={12} />
            Your next chapter starts here
          </div>
          <h1>
            Find your next
            <br />
            great skill.
          </h1>
          <p>
            Explore guided courses in data, technology, design and business—with
            daily practice, mentor support and portfolio-ready projects.
          </p>
          <div className="login-bullets">
            <span>
              <BookOpen
                size={14}
                style={{ verticalAlign: "-3px", marginRight: 5 }}
              />
              Multiple learning paths
            </span>
            <span>
              <BarChart3
                size={14}
                style={{ verticalAlign: "-3px", marginRight: 5 }}
              />
              Project-based learning
            </span>
            <span>
              <Award
                size={14}
                style={{ verticalAlign: "-3px", marginRight: 5 }}
              />
              Portfolio ready
            </span>
          </div>
        </div>
        <div style={{ fontSize: 10, color: "#a7a0bd" }}>
          A little progress each day adds up to a lot.
        </div>
      </section>
      <section className="login-card-wrap">
        <form className="login-card" onSubmit={enter}>
          <div className="eyebrow">WELCOME TO E-LEARNING PLATFORM</div>
          <h2>Let’s get you in.</h2>
          <p>Pick up where you left off or explore the learning portal.</p>
          {role === "mentor" && (
            <>
              <label className="field-label" htmlFor="phone">
                Phone number for account recovery
              </label>
              <input
                className="field"
                id="phone"
                type="tel"
                required
                disabled={submitting}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Your phone number"
                autoComplete="tel"
              />
            </>
          )}
          <label className="field-label" htmlFor="email">
            Email address
          </label>
          <input
            className="field"
            id="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            type="email"
            autoComplete="email"
            required
            disabled={submitting}
          />
          <label className="field-label" htmlFor="password">
            Password
          </label>
          <input
            className="field"
            id="password"
            type="password"
            autoComplete="current-password"
            minLength={12}
            required
            disabled={submitting}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 12 characters"
          />
          <a
            href="/forgot-password"
            className="text-link"
            style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}
          >
            Forgot password?
          </a>
          <div className="field-label">Signing in to the {role} portal</div>
          <button
            className="login-submit"
            type="submit"
            disabled={submitting}
            style={{ opacity: submitting ? 0.72 : 1 }}
          >
            {submitting
              ? "Signing in…"
              : role === "mentor"
                ? "Sign in / set up first mentor"
                : "Sign in to student portal"}{" "}
            <ArrowRight
              size={15}
              style={{ verticalAlign: "-3px", marginLeft: 5 }}
            />
          </button>
          {message && (
            <div
              className="notice"
              role="alert"
              style={{ background: "#fff0ef", color: "#a54c4c" }}
            >
              {message}
            </div>
          )}
          <div className="login-note">
            <ShieldCheck
              size={13}
              style={{ verticalAlign: "-3px", marginRight: 4 }}
            />{" "}
            Secure sign-in.{" "}
            <a
              href={role === "student" ? "/mentor/login" : "/student/login"}
              style={{ color: "#7358e8", fontWeight: 700 }}
            >
              {role === "student" ? "Mentor login" : "Student login"}
            </a>
            .{" "}
            <a
              href="/student/request-access"
              style={{ color: "#7358e8", fontWeight: 700 }}
            >
              Request a student account
            </a>
            .
          </div>
          <div
            style={{
              marginTop: 19,
              textAlign: "center",
              fontSize: 10,
              color: "#8d97a7",
            }}
          >
            By continuing, you agree to learn something new today.{" "}
            <Sparkles size={11} style={{ verticalAlign: "-2px" }} />
          </div>
        </form>
      </section>
    </div>
  );
}
