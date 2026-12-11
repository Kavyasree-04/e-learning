import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../db/migrations/011_active_membership_session.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
const route = readFileSync(new URL("../src/app/api/auth/memberships/route.ts", import.meta.url), "utf8");
const login = readFileSync(new URL("../src/app/api/auth/login/route.ts", import.meta.url), "utf8");

test("migration adds nullable active membership and a composite session-account foreign key", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS active_membership_id UUID/);
  assert.doesNotMatch(migration, /active_membership_id UUID NOT NULL|UPDATE dataquest\.dq_auth_sessions|SET active_membership_id/);
  assert.match(migration, /UNIQUE INDEX IF NOT EXISTS dq_organization_membership_id_learner_idx[\s\S]*\(id, learner_id\)/);
  assert.match(migration, /FOREIGN KEY \(active_membership_id, learner_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships \(id, learner_id\)/);
  assert.match(migration, /BEGIN;[\s\S]*COMMIT;/);
});

test("schema snapshot includes the exact migration 011 definition", () => {
  const marker = "-- Stage 10H active membership session foundation (migration 011).";
  const at = schema.lastIndexOf(marker);
  assert.notEqual(at, -1);
  const nextMarker = schema.indexOf("-- Stage 10I tenant-safe assignments (migration 012).", at);
  assert.equal(schema.slice(at + marker.length, nextMarker < 0 ? undefined : nextMarker).replace(/\r\n/g, "\n").trim(), migration.replace(/\r\n/g, "\n").trim());
});

test("organization context resolves membership and role from the database and fails closed", () => {
  assert.match(auth, /export async function currentOrganizationContext\(\)/);
  assert.match(auth, /m\.id = s\.active_membership_id AND m\.learner_id = s\.learner_id/);
  assert.match(auth, /m\.status = 'active' AND o\.status = 'approved'/);
  assert.match(auth, /m\.role AS "membershipRole"/);
  assert.match(auth, /return result\.rows\[0\] \?\? null/);
});

test("legacy sessions remain valid and login selects only a database-validated active membership", () => {
  assert.match(auth, /export async function currentUser\(\)/);
  assert.match(auth, /s\.active_membership_id AS "activeMembershipId"/);
  assert.match(login, /m\.status='active' AND o\.status='approved'/);
  assert.match(login, /memberships\.rows\.length === 1 \? memberships\.rows\[0\] : null/);
  assert.match(login, /active_membership_id\) VALUES\(\$1,\$2,now\(\)\+interval '7 days',\$3\)/);
  assert.match(login, /memberships\.rows\.length === 0 && user\.role !== requestedRole/);
  assert.doesNotMatch(login, /active_membership_id\s*=\s*body\.|organization_id\s*=\s*body\./);
});

test("membership listing is authenticated, account-scoped, approved-only, and no-store", () => {
  const getRoute = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(getRoute, /const user = await currentUser\(\)/);
  assert.match(getRoute, /WHERE m\.learner_id = \$1 AND m\.status = 'active' AND o\.status = 'approved'/);
  assert.match(getRoute, /\[user\.id\]/);
  assert.match(getRoute, /membershipId|organizationName|organizationSlug|m\.role/);
  assert.match(route, /Cache-Control": "private, no-store"/);
});

test("switch rejects foreign, pending, revoked, and suspended membership and updates only the session", () => {
  const postRoute = route.slice(route.indexOf("export async function POST"));
  assert.match(postRoute, /m\.id = \$1 AND m\.learner_id = \$2/);
  assert.match(postRoute, /m\.status = 'active' AND o\.status = 'approved'/);
  assert.match(postRoute, /FOR SHARE OF m, o/);
  assert.match(postRoute, /FOR UPDATE OF s/);
  assert.match(postRoute, /SET active_membership_id = \$1[\s\S]*WHERE token_hash = \$2 AND learner_id = \$3/);
  assert.doesNotMatch(postRoute, /UPDATE dataquest\.dq_learners|UPDATE dataquest\.dq_organization_memberships|UPDATE dataquest\.dq_organizations/);
  assert.doesNotMatch(postRoute, /body\.(organizationId|learnerId|accountId|role|status)/);
});

test("switch requires trusted Origin, bounded JSON, and a membership selector only", () => {
  const postRoute = route.slice(route.indexOf("export async function POST"));
  assert.ok(postRoute.indexOf("isTrustedOrigin") < postRoute.indexOf("currentUser"));
  assert.ok(postRoute.indexOf("currentUser") < postRoute.indexOf("readJsonObject"));
  assert.match(postRoute, /readJsonObject\(request, 4 \* 1024\)/);
  assert.match(postRoute, /Object\.keys\(body\)\[0\] !== "membershipId"/);
});
