"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, LoaderCircle, Mail, Phone, Save, ShieldCheck, UserRound } from "lucide-react";

type Profile = {
  full_name: string;
  email: string;
  phone: string;
  role: "student" | "mentor";
};

type FieldErrors = {
  full_name?: string;
  phone?: string;
};

async function responseData(response: Response): Promise<{ profile?: Profile; error?: string }> {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function profileApiUrl(): string {
  if (typeof window === "undefined") return "/api/profile";
  const role = new URLSearchParams(window.location.search).get("role");
  return role === "student" || role === "mentor"
    ? `/api/profile?role=${role}`
    : "/api/profile";
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingError, setLoadingError] = useState("");
  const [ambiguousSession, setAmbiguousSession] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");
  const savingRef = useRef(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadingError("");
    setAmbiguousSession(false);

    fetch(profileApiUrl(), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await responseData(response);
        if (response.status === 409) {
          setAmbiguousSession(true);
          return;
        }
        if (!response.ok || !data.profile) {
          throw new Error(data.error || "Could not load your profile. Please try again.");
        }
        setProfile(data.profile);
        setFullName(data.profile.full_name);
        setPhone(data.profile.phone);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadingError(error instanceof Error ? error.message : "Could not load your profile. Please try again.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reload]);

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    const normalizedName = fullName.normalize("NFC").trim().replace(/\s+/gu, " ");
    const normalizedPhone = phone.trim().replace(/\s+/gu, " ");

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      errors.full_name = "Use a name between 2 and 100 characters.";
    }
    if (
      normalizedPhone.length > 32 ||
      (normalizedPhone !== "" &&
        (!/^[+().\-\d ]+$/u.test(normalizedPhone) || (normalizedPhone.match(/\d/gu)?.length ?? 0) < 7))
    ) {
      errors.phone = "Enter a valid phone number with at least 7 digits, or leave it blank.";
    }
    return errors;
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || !profile) return;

    const errors = validate();
    setFieldErrors(errors);
    setSaveError("");
    setSaveSuccess("");
    if (Object.keys(errors).length > 0) return;

    savingRef.current = true;
    setSaving(true);
    try {
      const response = await fetch(profileApiUrl(), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ full_name: fullName, phone }),
      });
      const data = await responseData(response);
      if (!response.ok || !data.profile) {
        setSaveError(data.error || "Could not save your profile. Please try again.");
        return;
      }

      setProfile(data.profile);
      setFullName(data.profile.full_name);
      setPhone(data.profile.phone);
      setSaveSuccess("Your profile was updated.");
    } catch {
      setSaveError("Could not save your profile. Check your connection and try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const backHref = profile?.role === "mentor" ? "/mentor" : "/";
  const roleLabel = profile?.role === "mentor" ? "Mentor" : "Student";

  return (
    <main className="content" style={{ minHeight: "100vh", maxWidth: 1040 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 28 }}>
        <Link className="icon-button" href={backHref} aria-label="Back to dashboard">
          <ArrowLeft size={16} />
        </Link>
        <div>
          <div className="eyebrow">ACCOUNT</div>
          <h1 style={{ fontSize: "clamp(25px, 4vw, 34px)", margin: "5px 0 0" }}>Your profile</h1>
        </div>
      </header>

      {loading ? (
        <section className="panel" aria-live="polite" style={{ maxWidth: 760, margin: "0 auto" }}>
          <p style={{ display: "flex", alignItems: "center", gap: 9, color: "#78859a", margin: 0 }}>
            <LoaderCircle size={17} aria-hidden="true" /> Loading your profile…
          </p>
        </section>
      ) : ambiguousSession ? (
        <section className="panel" style={{ maxWidth: 560, margin: "0 auto", display: "grid", gap: 14 }}>
          <div className="eyebrow" style={{ color: "#7358e8" }}>CHOOSE ACCOUNT</div>
          <h2 style={{ fontSize: 20, margin: 0 }}>Both sessions are active</h2>
          <p style={{ color: "#68748a", fontSize: 13, lineHeight: 1.6, margin: 0 }}>
            You are signed in as both a student and a mentor in this browser. Choose which profile you want to open.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <a className="primary-btn" href="/profile?role=student">
              Open Student Profile
            </a>
            <a
              href="/profile?role=mentor"
              style={{
                border: "1px solid #dfe3ef",
                background: "#fff",
                color: "#34275f",
                padding: "11px 15px",
                borderRadius: 12,
                fontSize: 12,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              Open Mentor Profile
            </a>
          </div>
        </section>
      ) : loadingError ? (
        <section className="panel" role="alert" style={{ maxWidth: 760, margin: "0 auto" }}>
          <div className="notice" style={{ marginTop: 0, background: "#fff0ef", color: "#a54c4c" }}>
            {loadingError}
          </div>
          <button className="primary-btn" type="button" style={{ marginTop: 16 }} onClick={() => setReload((value) => value + 1)}>
            Try again
          </button>
          {loadingError.includes("Sign-in") && (
            <Link className="text-link" href="/login" style={{ marginTop: 15 }}>
              Go to sign in
            </Link>
          )}
        </section>
      ) : profile ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: 18, alignItems: "start" }}>
          <section className="panel">
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
              <div className="stat-icon" style={{ "--statcolor": "#7358e8", "--statbg": "#f0edff" } as React.CSSProperties}>
                <UserRound size={18} />
              </div>
              <div>
                <h2 style={{ fontSize: 18, margin: 0 }}>Personal details</h2>
                <p style={{ color: "#78859a", fontSize: 12, margin: "5px 0 0" }}>Keep your contact information up to date.</p>
              </div>
            </div>

            <form onSubmit={saveProfile} noValidate>
              <label className="field-label" htmlFor="profile-full-name">Full name</label>
              <input
                className="field"
                id="profile-full-name"
                name="full_name"
                autoComplete="name"
                maxLength={100}
                required
                value={fullName}
                aria-invalid={Boolean(fieldErrors.full_name)}
                aria-describedby={fieldErrors.full_name ? "profile-name-error" : undefined}
                disabled={saving}
                onChange={(event) => {
                  setFullName(event.target.value);
                  setFieldErrors((current) => ({ ...current, full_name: undefined }));
                  setSaveSuccess("");
                }}
              />
              {fieldErrors.full_name && <p id="profile-name-error" role="alert" style={{ color: "#a54c4c", fontSize: 12 }}>{fieldErrors.full_name}</p>}

              <label className="field-label" htmlFor="profile-email">Email address</label>
              <input
                className="field"
                id="profile-email"
                type="email"
                value={profile.email}
                readOnly
                aria-describedby="profile-email-help"
                style={{ background: "#f6f7fb", color: "#78859a" }}
              />
              <p id="profile-email-help" style={{ color: "#78859a", fontSize: 11, margin: "7px 0 0" }}>
                Email changes are managed separately for account security.
              </p>

              <label className="field-label" htmlFor="profile-phone">Phone number <span style={{ color: "#929cad", fontWeight: 500 }}>(optional)</span></label>
              <input
                className="field"
                id="profile-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={32}
                value={phone}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? "profile-phone-error" : undefined}
                disabled={saving}
                onChange={(event) => {
                  setPhone(event.target.value);
                  setFieldErrors((current) => ({ ...current, phone: undefined }));
                  setSaveSuccess("");
                }}
              />
              {fieldErrors.phone && <p id="profile-phone-error" role="alert" style={{ color: "#a54c4c", fontSize: 12 }}>{fieldErrors.phone}</p>}

              {saveError && <div className="notice" role="alert" style={{ background: "#fff0ef", color: "#a54c4c" }}>{saveError}</div>}
              {saveSuccess && <div className="notice" role="status"><CheckCircle2 size={14} style={{ verticalAlign: "-3px", marginRight: 5 }} />{saveSuccess}</div>}

              <button className="primary-btn" type="submit" disabled={saving} style={{ marginTop: 20, opacity: saving ? 0.7 : 1 }}>
                {saving ? <LoaderCircle size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                {saving ? "Saving…" : "Save changes"}
              </button>
            </form>
          </section>

          <aside className="panel" style={{ background: "#f5f3ff" }}>
            <div className="eyebrow" style={{ color: "#7358e8" }}>ACCOUNT TYPE</div>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 12, fontWeight: 750, color: "#34275f" }}>
              <ShieldCheck size={18} aria-hidden="true" /> {roleLabel}
            </div>
            <p style={{ color: "#68748a", fontSize: 12, lineHeight: 1.6, margin: "12px 0 0" }}>
              Your email address and account permissions are protected and can’t be changed from this profile.
            </p>
            <div style={{ borderTop: "1px solid #e6e1fb", marginTop: 18, paddingTop: 14, color: "#68748a", fontSize: 11 }}>
              <Mail size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} /> Email is read-only
              <br />
              <Phone size={13} style={{ verticalAlign: "-2px", margin: "11px 6px 0 0" }} /> Phone is optional
            </div>
          </aside>
        </div>
      ) : null}
    </main>
  );
}
