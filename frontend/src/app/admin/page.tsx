import { redirect } from "next/navigation";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import StudentRegistrationReview from "@/components/StudentRegistrationReview";

export const dynamic = "force-dynamic";

export default async function PlatformAdminPage() {
  const admin = await requirePlatformAdmin();
  if (!admin) redirect("/login");
  return <main style={{ maxWidth: 1050, margin: "0 auto", padding: "32px 20px" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginBottom: 24 }}>
      <div><div className="eyebrow">PLATFORM ADMINISTRATION</div><h1 style={{ margin: "8px 0" }}>Company access</h1><p>Review student registration requests.</p></div>
      <Link href={admin.role === "mentor" ? "/mentor" : "/"} className="text-link">Back to LMS</Link>
    </header>
    <StudentRegistrationReview />
  </main>;
}
