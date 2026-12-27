import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseReportRange, summarizeCompletion, summarizeProjects, summarizeQuiz } from "../src/lib/reporting.ts";

const route = readFileSync(new URL("../src/app/api/reports/route.ts", import.meta.url), "utf8");

test("date filters are UTC inclusive calendar dates with an exclusive next-day boundary", () => {
  const parsed = parseReportRange(new URLSearchParams("from=2026-02-28&to=2026-03-01"));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.range.fromTimestamp, "2026-02-28T00:00:00.000Z");
  assert.equal(parsed.range.toExclusiveTimestamp, "2026-03-02T00:00:00.000Z");
  assert.equal(parsed.range.timezone, "UTC");
});

test("date ranges reject invalid dates, duplicate/unknown fields and ranges over one year", () => {
  assert.equal(parseReportRange(new URLSearchParams("from=2026-02-30&to=2026-03-01")).ok, false);
  assert.equal(parseReportRange(new URLSearchParams("from=2026-01-01&from=2026-01-02&to=2026-01-05")).ok, false);
  assert.equal(parseReportRange(new URLSearchParams("from=2026-01-01&to=2026-01-05&learnerId=forged")).ok, false);
  assert.equal(parseReportRange(new URLSearchParams("from=2025-01-01&to=2026-01-02")).ok, false);
});

test("default range is the latest 30 UTC calendar days", () => {
  const parsed = parseReportRange(new URLSearchParams(), new Date("2026-12-11T16:30:00.000Z"));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.range.from, "2026-11-12");
  assert.equal(parsed.range.to, "2026-12-11");
});

test("completion counts and remaining days are bounded to the 90-day course", () => {
  assert.deepEqual(summarizeCompletion(31), { totalDays: 90, completedDays: 31, remainingDays: 59, completionPercentage: 34 });
  assert.equal(summarizeCompletion(100).remainingDays, 0);
  assert.equal(summarizeCompletion(-4).completedDays, 0);
});

test("quiz average is weighted by question count and empty results have no average", () => {
  assert.deepEqual(summarizeQuiz({ startedAttempts: 4, submittedAttempts: 3, inProgressAttempts: 1,
    abandonedAttempts: 0, scoreTotal: 7, questionTotal: 10 }), {
    startedAttempts: 4, submittedAttempts: 3, inProgressAttempts: 1, abandonedAttempts: 0, averagePercentage: 70,
  });
  assert.equal(summarizeQuiz({}).averagePercentage, null);
});

test("project counts include every review status and separate period events", () => {
  assert.deepEqual(summarizeProjects([
    { status: "submitted", count: 2 }, { status: "changes_requested", count: 1 },
    { status: "approved", count: 3 }, { status: "rejected", count: 1 },
  ], { versions: 4, reviews: 5, approved: 2, changesRequested: 2, rejected: 1 }), {
    totalSubmissions: 7,
    byStatus: { submitted: 2, changes_requested: 1, approved: 3, rejected: 1 },
    versionsSubmittedInRange: 4, reviewsInRange: 5,
    reviewDecisionsInRange: { approved: 2, changes_requested: 2, rejected: 1 },
  });
});

test("student and mentor reports use fail-closed role-aware auth, read-only snapshot, and parameterized learner scoping", () => {
  assert.match(route, /resolveOptionalRoleUser\(\s*request\.nextUrl\.searchParams\.getAll\("role"\)\s*\)/);
  assert.match(route, /auth\.status === "invalid_role"[\s\S]*status:\s*400/);
  assert.match(route, /auth\.status === "ambiguous"[\s\S]*status:\s*409/);
  assert.match(route, /auth\.status !== "ok"[\s\S]*status:\s*401/);
  assert.match(route, /if \(user\.role !== "student" && user\.role !== "mentor"\)[\s\S]*status:\s*403/);
  assert.match(route, /rangeParams\.delete\("role"\)/);
  assert.match(route, /parseReportRange\(rangeParams\)/);
  assert.match(route, /user\.role === "student"\s*\?\s*await getStudentReport\(client,\s*user\.id,\s*parsed\.range/);
  assert.match(route, /await getMentorReport\(client,\s*parsed\.range/);
  assert.match(route, /BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
  assert.match(route, /Cache-Control":\s*"private, no-store"/);
  assert.match(route, /FROM dataquest\.dq_day_progress[\s\S]*WHERE learner_id = \$1/);
  assert.match(route, /FROM dataquest\.dq_quiz_attempts[\s\S]*WHERE learner_id = \$1/);
  assert.match(route, /WHERE l\.role = 'student'\s+AND l\.account_status = 'active'/);
  assert.doesNotMatch(route, /request\.nextUrl\.searchParams\.get\(["']learnerId["']\)/);
  assert.match(route, /Completion dates are not stored/);
  assert.match(route, /savedDaysInRange/);
});
