import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const messages = readFileSync(new URL("../src/app/api/messages/route.ts", import.meta.url), "utf8");
const reports = readFileSync(new URL("../src/app/api/reports/route.ts", import.meta.url), "utf8");
const mentor = readFileSync(new URL("../src/app/api/mentor/route.ts", import.meta.url), "utf8");
const memberships = readFileSync(new URL("../src/app/api/auth/memberships/route.ts", import.meta.url), "utf8");

test("message read authorization binds only the intended positional parameters", () => {
  const patch = messages.slice(messages.indexOf("export async function PATCH"));
  assert.match(patch, /c\.organization_id=\$2[\s\S]*c\.\$\{membershipColumn\}=\$4[\s\S]*a\.organization_id=\$2[\s\S]*a\.\$\{accountColumn\}=\$3/);
  assert.match(patch, /const accessParams = scope\.kind === "tenant"[\s\S]*\[body\.conversationId,scope\.organizationId,scope\.accountId,scope\.membershipId\]/);
  assert.match(patch, /me\.role=\$3/);
  assert.match(patch, /\[body\.conversationId,scope\.accountId,role\]/);
});

test("legacy mentor reports explicitly bind null tenant selectors while keeping date positions valid", () => {
  const legacyRoster = reports.slice(reports.indexOf(": `SELECT l.id,l.full_name,l.email,l.last_active_at"), reports.indexOf(";\n  const result = await client.query<MentorReportRow>"));
  assert.match(legacyRoster, /\$2::uuid IS NULL AND \$3::uuid IS NULL/);
  assert.match(reports, /const values = scopeValues\(scope, range\)/);
  assert.match(reports, /COUNT\(\*\) FILTER \(WHERE p\.updated_at >= \$4 AND p\.updated_at < \$5\)/);
});

test("organization approval has no mentor or student authorization path", () => {
  assert.match(mentor, /body\.action === "approve"[\s\S]*status: 403/);
  assert.doesNotMatch(mentor, /UPDATE dataquest\.dq_organizations/);
  assert.doesNotMatch(memberships, /UPDATE dataquest\.dq_organizations|SET\s+status/);
});

test("membership switching accepts only a selector and validates ownership and state transactionally", () => {
  const post = memberships.slice(memberships.indexOf("export async function POST"));
  assert.match(post, /Object\.keys\(body\)\.length !== 1/);
  assert.match(post, /m\.id = \$1 AND m\.learner_id = \$2/);
  assert.match(post, /m\.status = 'active' AND o\.status = 'approved'/);
  assert.match(post, /FOR SHARE OF m, o/);
  assert.match(post, /UPDATE dataquest\.dq_auth_sessions[\s\S]*WHERE token_hash = \$2 AND learner_id = \$3/);
  assert.doesNotMatch(post, /body\.(learnerId|accountId|organizationId|role)/);
});
