import StudentDashboard from "@/components/StudentDashboard";
import { getAllLessonsSummary } from "@/lib/curriculum";

export default function HomePage() {
  const summaries = getAllLessonsSummary();
  return <StudentDashboard summaries={summaries} />;
}
