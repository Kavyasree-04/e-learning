"use client";

import { useEffect, useState } from "react";

type Role = "student" | "mentor";
type Membership = {
  membershipId: string;
  organizationName: string;
  organizationSlug: string;
  role: Role;
};
type SessionResponse = {
  user: { email: string; name: string; role: Role } | null;
  activeMembership: Membership | null;
  memberships: Membership[];
  membershipSelectionRequired?: boolean;
  membershipInvalid?: boolean;
  /** Display hint only; server APIs must independently authorize admin access. */
  platformAdmin?: boolean;
};

const portalPath = (role: Role) => role === "mentor" ? "/mentor" : "/";
const loginPath = (role: Role) => role === "mentor" ? "/mentor/login" : "/student/login";

export default function PortalGate({ role, children }: { role: Role; children: React.ReactNode }) {
  const [state, setState] = useState<"checking" | "selecting" | "ready" | "error">("checking");
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const [membershipInvalid, setMembershipInvalid] = useState(false);

  async function readSession(): Promise<SessionResponse | null> {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
    if (response.status === 401) {
      window.location.replace(loginPath(role));
      return null;
    }
    const data = await response.json() as SessionResponse;
    if (response.ok && !data.user) {
      window.location.replace(loginPath(role));
      return null;
    }
    if (!response.ok) throw new Error("Could not verify your sign-in.");
    return data;
  }

  function applySession(data: SessionResponse) {
    setMemberships(Array.isArray(data.memberships) ? data.memberships : []);
    setMembershipInvalid(Boolean(data.membershipInvalid));
    if (data.membershipSelectionRequired) {
      const options = Array.isArray(data.memberships) ? data.memberships : [];
      if (options.length === 0) {
        setError("Your organization access is no longer active. Contact your LMS administrator.");
        setState("error");
      } else {
        setError("");
        setSelectedId(options[0].membershipId);
        setState("selecting");
      }
      return;
    }
    const effectiveRole = data.activeMembership?.role ?? data.user?.role;
    if (effectiveRole !== role) {
      window.location.replace(portalPath(effectiveRole === "mentor" ? "mentor" : "student"));
      return;
    }
    setState("ready");
  }

  useEffect(() => {
    let active = true;
    void readSession().then((data) => {
      if (active && data) applySession(data);
    }).catch(() => {
      if (active) {
        setError("Could not verify your sign-in. Please try again.");
        setState("error");
      }
    });
    return () => { active = false; };
  }, [role]);

  async function chooseMembership(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || switching) return;
    setSwitching(true);
    setError("");
    try {
      const response = await fetch("/api/auth/memberships", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ membershipId: selectedId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not select that membership.");
      const session = await readSession();
      if (session) applySession(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select that membership.");
      setState("selecting");
    } finally {
      setSwitching(false);
    }
  }

  if (state === "ready") return <>{children}</>;
  if (state === "selecting") {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20, color: "#263246" }}>
        <form onSubmit={chooseMembership} style={{ width: "min(100%, 440px)", background: "white", border: "1px solid #e4e9f0", borderRadius: 14, padding: 24, boxShadow: "0 12px 36px #1f315014" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Choose your organization</h1>
          <p style={{ color: "#78859a", fontSize: 14, lineHeight: 1.5 }}>Select the active membership for this session.</p>
          {membershipInvalid && <p role="status" style={{ color: "#8a6530", fontSize: 13 }}>Your previous organization access changed. Choose an available membership.</p>}
          <label style={{ display: "grid", gap: 7, margin: "18px 0" }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Organization and role</span>
            <select className="field" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} required>
              {memberships.map((membership) => (
                <option key={membership.membershipId} value={membership.membershipId}>
                  {membership.organizationName} · {membership.role}
                </option>
              ))}
            </select>
          </label>
          {error && <p role="alert" style={{ color: "#a54c4c", fontSize: 13 }}>{error}</p>}
          <button className="login-submit" type="submit" disabled={switching || !selectedId}>
            {switching ? "Selecting…" : "Continue"}
          </button>
        </form>
      </main>
    );
  }
  return (
    <main role={state === "error" ? "alert" : "status"} style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#78859a", fontSize: 13, padding: 20 }}>
      {state === "checking" ? "Checking your sign-in…" : error || "Your organization access is unavailable."}
    </main>
  );
}
