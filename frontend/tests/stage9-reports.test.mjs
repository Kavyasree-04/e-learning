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

test("student and mentor reports use session-derived membership and scoped records", () => {
  assert.match(route, /const context = await currentOrganizationContext\(\)/);
  assert.match(route, /resolveProjectScope\(client, user, role, "share", context\)/);
  assert.match(route, /scope\.role === "student"\s*\? await getStudentReport\(client, scope/);
  assert.match(route, /organization_id IS NOT DISTINCT FROM \$2::uuid/);
  assert.match(route, /learner_membership_id IS NOT DISTINCT FROM \$3::uuid/);
  assert.match(route, /WHERE a\.mentor_id=\$1 AND a\.organization_id=\$2 AND a\.mentor_membership_id=\$3/);
  assert.match(route, /JOIN assigned a ON a\.id=p\.learner_id[\s\S]*p\.organization_id IS NOT DISTINCT FROM a\.organization_id[\s\S]*p\.learner_membership_id IS NOT DISTINCT FROM a\.learner_membership_id/);
  assert.match(route, /FROM dataquest\.dq_xp_awards x JOIN assigned a[\s\S]*x\.organization_id IS NOT DISTINCT FROM a\.organization_id[\s\S]*x\.learner_membership_id IS NOT DISTINCT FROM a\.learner_membership_id/);
  assert.match(route, /BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ/);
  assert.match(route, /awarded_at >= \$4 AND awarded_at < \$5/);
  assert.match(route, /submitted_at >= \$4 AND submitted_at < \$5/);
  assert.match(route, /v\.submitted_at >= \$4 AND v\.submitted_at < \$5/);
  assert.match(route, /r\.created_at >= \$4 AND r\.created_at < \$5/);
  assert.match(route, /Completion dates are not stored/);
  assert.match(route, /saved_days_in_range/);
});
