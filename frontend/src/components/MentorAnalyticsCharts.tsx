"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  type MentorAnalyticsLearner,
  buildCohortActivityBuckets,
  buildCohortQuizBuckets,
  buildLearnerComparisonData,
} from "@/lib/mentor-analytics";

type LearnerMetricKey = "completion" | "quiz" | "xp" | "submissions";
type DistributionMode = "activity" | "quizBands";

function useHasMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted;
}

function ChartEmptyState({
  height,
  message,
}: {
  height: number;
  message: string;
}) {
  return (
    <div
      style={{
        height,
        display: "grid",
        placeItems: "center",
        textAlign: "center",
        padding: "0 16px",
        marginTop: 12,
        borderRadius: 14,
        background: "#f8f9fc",
        border: "1px dashed #dde3ee",
        color: "#77849a",
        fontSize: 12,
        lineHeight: 1.6,
      }}
    >
      {message}
    </div>
  );
}

export function CohortLearnerPerformanceChart({
  learners,
  height = 220,
}: {
  learners: MentorAnalyticsLearner[];
  height?: number;
}) {
  const mounted = useHasMounted();
  const [metric, setMetric] = useState<LearnerMetricKey>("completion");

  const data = useMemo(
    () => buildLearnerComparisonData(learners, 10),
    [learners]
  );

  const quizLearnersCount = useMemo(
    () => learners.filter((l) => l.avg_quiz_pct !== null && l.quizzes_completed > 0).length,
    [learners]
  );

  const submissionsTotal = useMemo(
    () => learners.reduce((s, l) => s + (l.tasks_submitted || 0), 0),
    [learners]
  );

  const showQuizEmpty = metric === "quiz" && quizLearnersCount === 0;
  const showSubmissionsEmpty = metric === "submissions" && submissionsTotal === 0;

  const dataKey =
    metric === "completion"
      ? "completionPct"
      : metric === "quiz"
      ? "avgQuizChartValue"
      : metric === "xp"
      ? "xp"
      : "tasksSubmitted";

  const barColorFor = (pt: (typeof data)[number]) => {
    if (metric === "quiz") {
      if (pt.avgQuizPct === null) return "#d4dae6";
      return pt.avgQuizPct >= 70 ? "#7358e8" : "#e69b37";
    }
    if (metric === "completion") return "#42a777";
    if (metric === "xp") return "#7358e8";
    return "#5594cf";
  };

  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <div className="panel-title" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h3>Learner progress &amp; performance</h3>
          <span style={{ display: "block", marginTop: 3 }}>
            {learners.length > 10
              ? `Top 10 of ${learners.length} active learners`
              : `${learners.length} active learner${learners.length === 1 ? "" : "s"}`}
          </span>
        </div>
        <div
          role="group"
          aria-label="Learner chart metric"
          style={{
            display: "inline-flex",
            flexWrap: "wrap",
            gap: 4,
            background: "#f2f4fa",
            padding: 3,
            borderRadius: 9,
          }}
        >
          {(
            [
              { key: "completion", label: "Progress %" },
              { key: "quiz", label: "Quiz avg" },
              { key: "xp", label: "XP" },
              { key: "submissions", label: "Tasks" },
            ] as const
          ).map((opt) => {
            const active = metric === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => setMetric(opt.key)}
                style={{
                  border: 0,
                  borderRadius: 7,
                  padding: "4px 8px",
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: active ? "#fff" : "transparent",
                  color: active ? "#2b2545" : "#77849a",
                  boxShadow: active ? "0 1px 4px rgba(30,27,54,0.08)" : "none",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {learners.length === 0 ? (
        <ChartEmptyState
          height={height}
          message="No active learners in your cohort yet. Student completion, quiz averages, and task counts will appear here once accounts become active."
        />
      ) : showQuizEmpty ? (
        <ChartEmptyState
          height={height}
          message="No quiz attempts have been scored across the cohort yet."
        />
      ) : showSubmissionsEmpty ? (
        <ChartEmptyState
          height={height}
          message="No practical tasks or weekly project write-ups have been submitted yet."
        />
      ) : (
        <div style={{ width: "100%", height, marginTop: 12, minWidth: 0 }}>
          {mounted && (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#edf0f6"
                  vertical={false}
                />
                <XAxis
                  dataKey="shortName"
                  tick={{ fontSize: 10, fill: "#7d899d" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={
                    metric === "completion" || metric === "quiz"
                      ? [0, 100]
                      : [0, "auto"]
                  }
                  allowDecimals={false}
                  tickFormatter={(v) =>
                    metric === "completion" || metric === "quiz"
                      ? `${v}%`
                      : `${v}`
                  }
                  tick={{ fontSize: 10, fill: "#7d899d" }}
                  axisLine={false}
                  tickLine={false}
                />
                {metric === "quiz" && (
                  <ReferenceLine
                    y={70}
                    stroke="#e69b37"
                    strokeDasharray="4 4"
                    strokeOpacity={0.75}
                  />
                )}
                <Tooltip
                  cursor={{ fill: "#f4f6fc" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as (typeof data)[number];
                    return (
                      <div
                        style={{
                          background: "#24203b",
                          color: "#fff",
                          padding: "8px 11px",
                          borderRadius: 10,
                          fontSize: 11,
                          lineHeight: 1.55,
                          boxShadow: "0 8px 20px rgba(36,32,59,0.22)",
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>{item.fullName}</div>
                        <div style={{ color: "#d7d0ff" }}>
                          Progress: {item.daysCompleted}/90 days (
                          {item.completionPct}%) · {item.xp.toLocaleString()} XP
                        </div>
                        <div style={{ color: "#d7d0ff" }}>
                          Quiz avg:{" "}
                          {item.avgQuizPct !== null
                            ? `${item.avgQuizPct}% (${item.quizzesCompleted} quiz${
                                item.quizzesCompleted === 1 ? "" : "zes"
                              })`
                            : "No quizzes yet"}
                        </div>
                        <div style={{ color: "#d7d0ff" }}>
                          Submissions: {item.projectsSubmitted} project
                          {item.projectsSubmitted === 1 ? "" : "s"} ·{" "}
                          {item.tasksSubmitted} total write-up
                          {item.tasksSubmitted === 1 ? "" : "s"}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey={dataKey} radius={[8, 8, 2, 2]} maxBarSize={36}>
                  {data.map((entry) => (
                    <Cell key={entry.email} fill={barColorFor(entry)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      )}
    </div>
  );
}

export function CohortEngagementDistributionChart({
  learners,
  height = 220,
}: {
  learners: MentorAnalyticsLearner[];
  height?: number;
}) {
  const mounted = useHasMounted();
  const [mode, setMode] = useState<DistributionMode>("activity");

  const data = useMemo(
    () =>
      mode === "activity"
        ? buildCohortActivityBuckets(learners)
        : buildCohortQuizBuckets(learners),
    [learners, mode]
  );

  const anyScoredQuiz = useMemo(
    () => learners.some((l) => (l.quizzes_completed || 0) > 0),
    [learners]
  );

  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <div className="panel-title" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h3>Cohort activity &amp; quiz bands</h3>
          <span style={{ display: "block", marginTop: 3 }}>
            {mode === "activity"
              ? "Learners grouped by last active timestamp"
              : "Learners grouped by scored quiz average"}
          </span>
        </div>
        <div
          role="group"
          aria-label="Cohort distribution view"
          style={{
            display: "inline-flex",
            gap: 4,
            background: "#f2f4fa",
            padding: 3,
            borderRadius: 9,
          }}
        >
          {(
            [
              { key: "activity", label: "Activity" },
              { key: "quizBands", label: "Quiz bands" },
            ] as const
          ).map((opt) => {
            const active = mode === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(opt.key)}
                style={{
                  border: 0,
                  borderRadius: 7,
                  padding: "4px 8px",
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: active ? "#fff" : "transparent",
                  color: active ? "#2b2545" : "#77849a",
                  boxShadow: active ? "0 1px 4px rgba(30,27,54,0.08)" : "none",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {learners.length === 0 ? (
        <ChartEmptyState
          height={height}
          message="No cohort engagement data recorded yet. Activity windows and quiz bands populate automatically from student activity."
        />
      ) : mode === "quizBands" && !anyScoredQuiz ? (
        <ChartEmptyState
          height={height}
          message="No scored quizzes in this cohort yet. Switch to Activity view or wait for learners to submit a quiz."
        />
      ) : (
        <div style={{ width: "100%", height, marginTop: 12, minWidth: 0 }}>
          {mounted && (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                margin={{ top: 10, right: 8, left: -18, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#edf0f6"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: "#7d899d" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  domain={[0, "auto"]}
                  tick={{ fontSize: 10, fill: "#7d899d" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "#f4f6fc" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as (typeof data)[number];
                    return (
                      <div
                        style={{
                          background: "#24203b",
                          color: "#fff",
                          padding: "8px 11px",
                          borderRadius: 10,
                          fontSize: 11,
                          lineHeight: 1.55,
                          boxShadow: "0 8px 20px rgba(36,32,59,0.22)",
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>
                          {item.label}: {item.count} learner
                          {item.count === 1 ? "" : "s"}
                        </div>
                        <div style={{ color: "#d7d0ff" }}>
                          {item.description}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="count" radius={[8, 8, 2, 2]} maxBarSize={44}>
                  {data.map((entry) => (
                    <Cell key={entry.label} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      )}
    </div>
  );
}
