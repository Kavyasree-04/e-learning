import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../db/migrations/013_tenant_progress_xp.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const route = readFileSync(new URL("../src/app/api/progress/route.ts", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");

test("migration adds tenant ownership without backfilling legacy progress or XP", () => {
  assert.match(migration, /dq_day_progress[\s\S]*ADD COLUMN IF NOT EXISTS organization_id UUID[\s\S]*ADD COLUMN IF NOT EXISTS learner_membership_id UUID/);
  assert.match(migration, /dq_xp_awards[\s\S]*ADD COLUMN IF NOT EXISTS organization_id UUID[\s\S]*ADD COLUMN IF NOT EXISTS learner_membership_id UUID/);
  assert.doesNotMatch(migration, /UPDATE dataquest\.dq_(day_progress|xp_awards)|SET organization_id|SET learner_membership_id/);
  assert.match(migration, /CHECK \([\s\S]*organization_id IS NULL AND learner_membership_id IS NULL[\s\S]*organization_id IS NOT NULL AND learner_membership_id IS NOT NULL/);
});

test("legacy and tenant rows retain separate uniqueness while memberships bind account and organization", () => {
  assert.match(migration, /dq_day_progress_legacy_learner_day_unique[\s\S]*\(learner_id, day_number\)[\s\S]*WHERE organization_id IS NULL/);
  assert.match(migration, /dq_day_progress_tenant_membership_day_unique[\s\S]*\(organization_id, learner_membership_id, day_number\)[\s\S]*WHERE organization_id IS NOT NULL/);
  assert.match(migration, /dq_xp_awards_legacy_learner_day_unique[\s\S]*\(learner_id, day_number\)[\s\S]*WHERE organization_id IS NULL/);
  assert.match(migration, /dq_xp_awards_tenant_membership_day_unique[\s\S]*\(organization_id, learner_membership_id, day_number\)[\s\S]*WHERE organization_id IS NOT NULL/);
  assert.match(migration, /FOREIGN KEY \(learner_membership_id, organization_id, learner_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships \(id, organization_id, learner_id\)/);
});

test("tenant writes require an active student membership, approved organization, and active account", () => {
  for (const role of ["dataquest.enforce_tenant_day_progress", "dataquest.enforce_tenant_xp_award"]) {
    const start = migration.indexOf(`CREATE OR REPLACE FUNCTION ${role}`);
    const end = migration.indexOf("$$;", start) + 3;
    const fn = migration.slice(start, end);
    assert.match(fn, /actual_role IS DISTINCT FROM 'student'/);
    assert.match(fn, /membership_status IS DISTINCT FROM 'active'/);
    assert.match(fn, /organization_status IS DISTINCT FROM 'approved'/);
    assert.match(fn, /account_status IS DISTINCT FROM 'active'/);
    assert.match(fn, /FOR SHARE OF m, o, l/);
  }
});

test("XP awards are append-only while the existing learner cascade is retained", () => {
  assert.match(migration, /BEFORE INSERT ON dataquest\.dq_xp_awards/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON dataquest\.dq_xp_awards/);
  assert.match(migration, /Verified XP awards are append-only/);
  assert.match(migration, /TG_OP = 'DELETE' AND pg_trigger_depth\(\) > 1/);
});

test("progress API uses server session and membership context, never client tenant identities", () => {
  assert.match(route, /currentOrganizationContext\(\)/);
  assert.match(route, /currentUser\(\)/);
  assert.match(route, /FROM dataquest\.dq_auth_sessions s[\s\S]*s\.learner_id = \$2[\s\S]*FOR SHARE OF s, l/);
  assert.match(route, /m\.id = \$1 AND m\.learner_id = \$2[\s\S]*m\.status = 'active' AND m\.role = 'student' AND o\.status = 'approved'/);
  assert.match(route, /if \(!context \|\| context\.membershipId !== selectedMembershipId/);
  assert.match(route, /return \{ kind: "legacy", learnerId: user\.id \}/);
  assert.doesNotMatch(route, /fields\.(organizationId|learnerId|accountId|membershipId|role|xp|status)/);
});

test("tenant reads and writes are isolated by organization and membership; legacy reads remain null-scoped", () => {
  assert.match(route, /WHERE d\.learner_id = \$1 AND d\.organization_id = \$2 AND d\.learner_membership_id = \$3/);
  assert.match(route, /WHERE d\.learner_id = \$1 AND d\.organization_id IS NULL AND d\.learner_membership_id IS NULL/);
  assert.match(route, /WHERE learner_id = \$1 AND organization_id = \$2 AND learner_membership_id = \$3/);
  assert.match(route, /WHERE learner_id = \$1 AND organization_id IS NULL AND learner_membership_id IS NULL/);
  assert.match(route, /ON CONFLICT \(organization_id, learner_membership_id, day_number\) WHERE organization_id IS NOT NULL/);
  assert.match(route, /ON CONFLICT \(learner_id, day_number\) WHERE organization_id IS NULL/);
});

test("progress validations and write protections remain intact", () => {
  assert.match(route, /isTrustedOrigin\(request\.headers\.get\("origin"\)\)/);
  assert.match(route, /MAX_REQUEST_BODY_BYTES = 96 \* 1024/);
  assert.match(route, /MAX_TASK_RESPONSE_LENGTH = 12_000/);
  assert.match(route, /courseDays\.some\(\(courseDay\) => courseDay\.day === day\)/);
  assert.match(route, /status = CASE WHEN saved\.status = 'completed' THEN saved\.status ELSE 'in_progress' END/);
  assert.match(route, /verified_xp_earned/);
  assert.doesNotMatch(route, /INSERT INTO dataquest\.dq_xp_awards|UPDATE dataquest\.dq_xp_awards/);
});

test("schema snapshot includes exact migration 013 definition", () => {
  const marker = "-- Stage 10K tenant-aware progress and XP (migration 013).";
  const at = schema.lastIndexOf(marker);
  assert.notEqual(at, -1);
  const nextMarker = schema.indexOf("-- Stage 10L tenant-aware quiz attempt storage (migration 014).", at);
  assert.notEqual(nextMarker, -1);
  assert.equal(schema.slice(at + marker.length, nextMarker).replace(/\r\n/g, "\n").trim(), migration.replace(/\r\n/g, "\n").trim());
});

test("active organization context remains database-derived", () => {
  assert.match(auth, /m\.id = s\.active_membership_id AND m\.learner_id = s\.learner_id/);
  assert.match(auth, /m\.status = 'active' AND o\.status = 'approved'/);
});
