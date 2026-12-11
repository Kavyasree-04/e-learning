import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const route = fs.readFileSync(path.join(root, "src/app/api/reports/route.ts"), "utf8");
const helper = fs.readFileSync(path.join(root, "src/lib/reporting.ts"), "utf8");
const scope = fs.readFileSync(path.join(root, "src/lib/project-scope.ts"), "utf8");

test("report authorization uses session membership role and fails closed on stale or invalid context", () => {
  assert.match(route, /currentOrganizationContext\(\)/);
  assert.match(route, /const role = context\?\.membershipRole \?\? user\.role/);
  assert.match(route, /resolveProjectScope\(client, user, role, "share", context\)/);
  assert.match(route, /if \(!scope\)[\s\S]*Report access is unavailable/);
  assert.match(scope, /if \(context\) return null/);
  assert.match(route, /Cache-Control": "private, no-store/);
});

test("student reports isolate every table by account, organization and membership, including null-scoped legacy data", () => {
  const student = route.slice(route.indexOf("async function getStudentReport"), route.indexOf("async function getMentorReport"));
  assert.match(route, /return `\$\{alias\}\.learner_id=\$1 AND \$\{alias\}\.organization_id IS NOT DISTINCT FROM \$2::uuid/);
  for (const table of ["dq_day_progress", "dq_xp_awards", "dq_quiz_attempts", "dq_project_submissions", "dq_project_reviews"]) {
    assert.match(student, new RegExp(`FROM dataquest\\.${table}`));
  }
  assert.match(route, /learner_membership_id IS NOT DISTINCT FROM \$3::uuid/);
  assert.match(student, /scopedIdentity\("vs"\)/);
  assert.match(student, /r\.learner_membership_id IS NOT DISTINCT FROM s\.learner_membership_id/);
  assert.match(student, /s\.organization_id IS NULL OR r\.learner_id=s\.learner_id/);
  assert.match(student, /vs\.organization_id IS NULL OR v\.learner_id=vs\.learner_id/);
});

test("mentor reports derive the roster from active same-organization assignments", () => {
  const mentor = route.slice(route.indexOf("async function getMentorReport"));
  assert.match(mentor, /a\.mentor_id=\$1 AND a\.organization_id=\$2 AND a\.mentor_membership_id=\$3/);
  assert.match(mentor, /lm\.role='student' AND lm\.status='active'/);
  assert.match(mentor, /o\.status='approved'/);
  assert.match(mentor, /a\.learner_membership_id=lm\.id/);
  assert.match(mentor, /a\.organization_id IS NULL[\s\S]*a\.mentor_membership_id IS NULL AND a\.learner_membership_id IS NULL/);
});

test("mentor progress and XP aggregates join on membership as well as learner identity", () => {
  const mentor = route.slice(route.indexOf("async function getMentorReport"));
  for (const alias of ["p", "x", "q", "s"]) {
    assert.match(mentor, new RegExp(`${alias}\\.organization_id IS NOT DISTINCT FROM a\\.organization_id`));
    assert.match(mentor, new RegExp(`${alias}\\.learner_membership_id IS NOT DISTINCT FROM a\\.learner_membership_id`));
  }
  assert.match(mentor, /SUM\(x\.xp_amount\)/);
});

test("quiz, project versions and review counts remain in the learner's assigned scope", () => {
  const mentor = route.slice(route.indexOf("async function getMentorReport"));
  assert.match(mentor, /q\.learner_membership_id IS NOT DISTINCT FROM a\.learner_membership_id/);
  assert.match(mentor, /v\.learner_membership_id IS NOT DISTINCT FROM s\.learner_membership_id/);
  assert.match(mentor, /r\.learner_membership_id IS NOT DISTINCT FROM s\.learner_membership_id/);
  assert.match(mentor, /v\.submitted_at >= \$4 AND v\.submitted_at < \$5/);
  assert.match(mentor, /r\.created_at >= \$4 AND r\.created_at < \$5/);
});

test("report aggregation and date filter boundaries remain accurate and UTC based", () => {
  assert.match(helper, /toExclusiveTimestamp: endDate\.toISOString\(\)/);
  assert.match(helper, /days > 366/);
  assert.match(helper, /scoreTotal \/ questionTotal/);
  assert.match(route, /Completion dates are not stored/);
});

test("legacy report queries require explicit null tenant references", () => {
  const legacyMentor = route.slice(route.indexOf(": `SELECT l.id,l.full_name,l.email,l.last_active_at"), route.indexOf(";\n  const result = await client.query"));
  assert.match(legacyMentor, /a\.organization_id IS NULL/);
  assert.match(legacyMentor, /a\.mentor_membership_id IS NULL AND a\.learner_membership_id IS NULL/);
  assert.match(route, /IS NOT DISTINCT FROM \$2::uuid/);
  assert.match(route, /IS NOT DISTINCT FROM \$3::uuid/);
});

