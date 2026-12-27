import { redirect } from "next/navigation";
import StudentDashboard from "@/components/StudentDashboard";
import { currentUser } from "@/lib/auth";
import { getAllLessonsSummary } from "@/lib/curriculum";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let user: Awaited<ReturnType<typeof currentUser>>;
  try {
    user = await currentUser("student");
  } catch {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          color: "#78859a",
          fontSize: 13,
          padding: 24,
          textAlign: "center",
        }}
      >
        Unable to verify your sign-in right now. Please refresh the page to try
        again.
      </main>
    );
  }

  if (!user) {
    redirect("/student/login");
  }

  const summaries = getAllLessonsSummary();
  return <StudentDashboard summaries={summaries} />;
}
