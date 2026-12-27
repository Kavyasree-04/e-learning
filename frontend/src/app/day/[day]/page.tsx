import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import DayWorkspace from "@/components/DayWorkspace";
import { currentUser } from "@/lib/auth";
import { getCourseDay, getDayLesson } from "@/lib/curriculum";
import { getStudentMaxUnlockedDay } from "@/lib/progress";

export const dynamic = "force-dynamic";

export default async function DayPage({
  params,
}: {
  params: Promise<{ day: string }>;
}) {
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

  const { day } = await params;
  const n = Number(day);
  const courseDay = getCourseDay(n);
  const lesson = getDayLesson(n);

  if (!courseDay || !lesson) {
    notFound();
  }

  const maxUnlockedDay = await getStudentMaxUnlockedDay(user.id);
  if (n > maxUnlockedDay) {
    return (
      <main
        style={{
          minHeight: "100vh",
          background: "#f6f7fb",
          display: "grid",
          placeItems: "center",
          padding: 24,
        }}
      >
        <section
          className="panel"
          style={{
            maxWidth: 500,
            width: "100%",
            padding: "32px 28px",
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: 16,
              background: "#f1edff",
              color: "#7358e8",
              display: "grid",
              placeItems: "center",
              margin: "0 auto 16px",
            }}
          >
            <LockKeyhole size={24} />
          </div>
          <div className="eyebrow" style={{ color: "#7358e8" }}>
            SESSION LOCKED
          </div>
          <h1 style={{ fontSize: 24, margin: "8px 0 10px" }}>
            Day {n}: {courseDay.title.replace("PROJECT: ", "")}
          </h1>
          <p
            style={{
              fontSize: 13,
              color: "#5d6b82",
              lineHeight: 1.7,
              margin: "0 0 22px",
            }}
          >
            Complete each session in order to unlock the next one. Finish{" "}
            <b>Day {maxUnlockedDay}</b> (submit the practical task and pass its
            5-question quiz) before opening Day {n}.
          </p>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <Link href={`/day/${maxUnlockedDay}`} className="primary-btn">
              Go to Day {maxUnlockedDay} <ArrowRight size={14} />
            </Link>
            <Link
              href="/"
              style={{
                border: "1px solid #dfe3ef",
                background: "#fff",
                color: "#435166",
                padding: "10px 14px",
                borderRadius: 12,
                fontSize: 12,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ArrowLeft size={14} /> Back to dashboard
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <DayWorkspace
      courseDay={courseDay}
      lesson={lesson}
      initialMaxUnlockedDay={maxUnlockedDay}
    />
  );
}
