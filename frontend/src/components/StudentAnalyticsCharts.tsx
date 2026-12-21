"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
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

export type AnalyticsWorldMeta = {
  name: string;
  start: number;
  end: number;
  color: string;
};

export type AnalyticsProgressRow = {
  day: number;
  status: string;
  xp_earned: number;
};

export type AnalyticsQuizRow = {
  day: number;
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
};

export type AnalyticsDayMeta = {
  day: number;
  title: string;
};

type WorldMetricKey = "completion" | "xp" | "quiz";

type WorldDatum = {
  shortName: string;
  fullName: string;
  color: string;
  completedDays: number;
  totalDays: number;
  completionPct: number;
  xpEarned: number;
  avgQuizPct: number;
  scoredQuizzes: number;
};

const SHORT_WORLD_NAMES: Record<string, string> = {
  "Spreadsheet Village": "Sheets",
  "SQL Vault": "SQL",
  "Python Jungle": "Python",
  "Statistics Peaks": "Stats",
  "Dashboard City": "Dashboards",
  "Summit Observatory": "Summit",
};

function useHasMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted;
}

export function QuizScoreTrendChart({
  quizAttempts,
  summaries,
  height = 205,
}: {
  quizAttempts: AnalyticsQuizRow[];
  summaries: AnalyticsDayMeta[];
  height?: number;
}) {
  const mounted = useHasMounted();

  const data = useMemo(() => {
    return quizAttempts
      .slice()
      .sort((a, b) => a.day - b.day)
      .map((q) => {
        const dayInfo = summaries[q.day - 1];
        return {
          label: `D${q.day}`,
          day: q.day,
          title: dayInfo ? dayInfo.title.replace("PROJECT: ", "") : `Day ${q.day}`,
          percentage: q.percentage,
          score: q.score,
          total: q.total,
          passed: q.passed,
        };
      });
  }, [quizAttempts, summaries]);

  const latest = data.length > 0 ? data[data.length - 1] : null;

  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <div className="panel-title">
        <div>
          <h3>Quiz score trend</h3>
        </div>
        <span>
          {latest
            ? `LATEST: ${latest.percentage}% · ${data.length} SCORED`
            : "NO QUIZZES YET"}
        </span>
      </div>

      {data.length === 0 ? (
        <div
          style={{
            height,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            padding: "0 16px",
            marginTop: 10,
            borderRadius: 14,
            background: "#f8f9fc",
            border: "1px dashed #dde3ee",
            color: "#77849a",
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          Complete a 5-question quiz in any unlocked day to plot your score
          progression here.
        </div>
      ) : (
        <div style={{ width: "100%", height, marginTop: 12 }}>
          {mounted && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data}
                margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="dqQuizAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7358e8" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#7358e8" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#edf0f6" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: "#7d899d" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 20, 40, 60, 80, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 10, fill: "#7d899d" }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine
                  y={60}
                  stroke="#42a777"
                  strokeDasharray="4 4"
                  strokeOpacity={0.7}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as (typeof data)[number];
                    return (
                      <div
                        style={{
                          background: "#24203b",
                          color: "#fff",
                          padding: "8px 11px",
                          borderRadius: 10,
                          fontSize: 11,
                          lineHeight: 1.5,
                          boxShadow: "0 8px 20px rgba(36,32,59,0.22)",
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>
                          Day {pt.day}: {pt.title}
                        </div>
                        <div style={{ color: "#d7d0ff" }}>
                          Score: {pt.score}/{pt.total} ({pt.percentage}%) ·{" "}
                          {pt.passed ? "Passed" : "Needs review"}
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="percentage"
                  stroke="#7358e8"
                  strokeWidth={2.5}
                  fill="url(#dqQuizAreaFill)"
                  dot={{ r: 4, fill: "#7358e8", stroke: "#fff", strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: "#5a3fd4", stroke: "#fff", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      )}
    </div>
  );
}

export function WorldAnalyticsChart({
  worlds,
  progress,
  quizAttempts,
  height = 205,
}: {
  worlds: AnalyticsWorldMeta[];
  progress: AnalyticsProgressRow[];
  quizAttempts: AnalyticsQuizRow[];
  height?: number;
}) {
  const mounted = useHasMounted();
  const [metric, setMetric] = useState<WorldMetricKey>("completion");

  const data = useMemo<WorldDatum[]>(() => {
    const progressByDay = new Map(progress.map((p) => [p.day, p]));
    const quizByDay = new Map(quizAttempts.map((q) => [q.day, q]));

    return worlds.map((w) => {
      const totalDays = w.end - w.start + 1;
      let completedDays = 0;
      let xpEarned = 0;
      let quizPctSum = 0;
      let scoredQuizzes = 0;

      for (let d = w.start; d <= w.end; d++) {
        const p = progressByDay.get(d);
        if (p?.status === "completed") completedDays += 1;
        if (p?.xp_earned) xpEarned += p.xp_earned;

        const q = quizByDay.get(d);
        if (q) {
          quizPctSum += q.percentage;
          scoredQuizzes += 1;
        }
      }

      return {
        shortName: SHORT_WORLD_NAMES[w.name] ?? w.name,
        fullName: w.name,
        color: w.color,
        completedDays,
        totalDays,
        completionPct: Math.round((completedDays / totalDays) * 100),
        xpEarned,
        avgQuizPct: scoredQuizzes > 0 ? Math.round(quizPctSum / scoredQuizzes) : 0,
        scoredQuizzes,
      };
    });
  }, [worlds, progress, quizAttempts]);

  const dataKey: keyof WorldDatum =
    metric === "completion"
      ? "completionPct"
      : metric === "xp"
      ? "xpEarned"
      : "avgQuizPct";

  return (
    <div className="panel" style={{ minWidth: 0 }}>
      <div className="panel-title" style={{ gap: 8, flexWrap: "wrap" }}>
        <h3>World-by-world analytics</h3>
        <div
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
              { key: "completion", label: "Progress %" },
              { key: "xp", label: "XP" },
              { key: "quiz", label: "Quiz %" },
            ] as const
          ).map((opt) => {
            const active = metric === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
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

      <div style={{ width: "100%", height, marginTop: 12 }}>
        {mounted && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#edf0f6" vertical={false} />
              <XAxis
                dataKey="shortName"
                tick={{ fontSize: 10, fill: "#7d899d" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={metric === "xp" ? [0, "auto"] : [0, 100]}
                tickFormatter={(v) => (metric === "xp" ? `${v}` : `${v}%`)}
                tick={{ fontSize: 10, fill: "#7d899d" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "#f4f6fc" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as WorldDatum;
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
                        Completed: {item.completedDays}/{item.totalDays} days (
                        {item.completionPct}%)
                      </div>
                      <div style={{ color: "#d7d0ff" }}>
                        XP earned: {item.xpEarned.toLocaleString()} XP
                      </div>
                      <div style={{ color: "#d7d0ff" }}>
                        Quiz avg:{" "}
                        {item.scoredQuizzes > 0
                          ? `${item.avgQuizPct}% (${item.scoredQuizzes} quiz${item.scoredQuizzes === 1 ? "" : "zes"})`
                          : "No quizzes yet"}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey={dataKey} radius={[8, 8, 2, 2]} maxBarSize={36}>
                {data.map((entry) => (
                  <Cell key={entry.fullName} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
