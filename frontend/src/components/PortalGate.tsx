"use client";

import { useEffect, useState } from "react";

export default function PortalGate({
  role,
  children,
}: {
  role: "student" | "mentor";
  children: React.ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;

    fetch(`/api/auth/session?role=${role}`, { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 503) {
          throw new Error("Session service temporarily unavailable");
        }

        if (!response.ok) {
          throw new Error("Could not verify session");
        }

        return response.json();
      })
      .then(({ user }) => {
        if (!active) return;

        if (user?.role !== role) {
          window.location.replace(
            role === "mentor" ? "/mentor/login" : "/student/login"
          );
          return;
        }

        setReady(true);
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [role]);

  if (error) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          color: "#78859a",
          fontSize: 13,
        }}
      >
        Unable to verify your sign-in. Please refresh the page to try again.
      </main>
    );
  }

  if (!ready) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          color: "#78859a",
          fontSize: 13,
        }}
      >
        Checking your sign-in…
      </main>
    );
  }

  return <>{children}</>;
}
