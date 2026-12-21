"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

export default function PlatformAdminNavLink() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (active) setVisible(data?.platformAdmin === true); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  if (!visible) return null;
  return <Link className="nav-link" href="/admin"><ShieldCheck />Platform administration</Link>;
}
