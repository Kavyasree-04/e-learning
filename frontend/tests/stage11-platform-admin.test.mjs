import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../db/migrations/019_platform_administrator_grant.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const helper = readFileSync(new URL("../src/lib/platform-admin.ts", import.meta.url), "utf8");
const session = readFileSync(new URL("../src/app/api/auth/session/route.ts", import.meta.url), "utf8");
const learnerSchema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8").slice(0, 900);

function normalizeSql(value) {
  return value.replace(/^\s*--.*$/gm, "").replace(/\s+/g, " ").trim();
}

test("migration adds one separate active grant and no account is auto-promoted", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS dataquest\.dq_platform_admin_grants/);
  assert.match(migration, /learner_id UUID NOT NULL[\s\S]*REFERENCES dataquest\.dq_learners\(id\) ON DELETE RESTRICT/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS dq_platform_admin_one_active_grant_idx[\s\S]*WHERE revoked_at IS NULL/);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+dataquest\.dq_platform_admin_grants/i);
  assert.doesNotMatch(migration, /UPDATE\s+dataquest\.dq_learners/i);
});

test("grant/revocation events are audited and immutable", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS dataquest\.dq_platform_admin_audit/);
  assert.match(migration, /AFTER INSERT OR UPDATE OR DELETE ON dataquest\.dq_platform_admin_grants/);
  assert.match(migration, /INSERT INTO dataquest\.dq_platform_admin_audit[\s\S]*'granted'/);
  assert.match(migration, /INSERT INTO dataquest\.dq_platform_admin_audit[\s\S]*'revoked'/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON dataquest\.dq_platform_admin_audit/);
  assert.match(migration, /NEW\.granted_by_learner_id <> NEW\.learner_id|granted_by_learner_id <> learner_id/);
});

test("schema snapshot matches migration 019", () => {
  const start = schema.indexOf("-- Stage 11B Platform Administrator authorization (migration 019).");
  const end = schema.indexOf("-- Stage 11F student registration approval (migration 020).", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  assert.equal(normalizeSql(schema.slice(start, end)), normalizeSql(migration));
});

test("authorization requires the authenticated account and an active database grant", () => {
  assert.match(helper, /^import "server-only";/);
  assert.match(helper, /currentUser\(\)/);
  assert.match(helper, /export async function requirePlatformAdmin\(\)/);
  assert.match(helper, /g\.learner_id = \$1 AND g\.revoked_at IS NULL/);
  assert.match(helper, /l\.account_status = 'active'/);
  assert.match(helper, /\[user\.id\]/);
  assert.match(helper, /return result\.rowCount === 1 \? user : null/);
  assert.match(helper, /catch \{[\s\S]*return null/);
  const helperCode = helper.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(helperCode, /request\.|body\.|membershipRole|activeMembershipId\s*===\s*["']admin/);
});

test("session exposes a database-derived UI hint without replacing mentor/student role", () => {
  assert.match(session, /EXISTS \(SELECT 1 FROM dataquest\.dq_platform_admin_grants g WHERE g\.learner_id=l\.id AND g\.revoked_at IS NULL\) AS platform_admin/);
  assert.match(session, /platformAdmin: Boolean\(row\.platform_admin\)/);
  assert.match(session, /platformAdmin: false/);
  assert.match(session, /role: activeMembership\?\.role \?\? row\.account_role/);
  assert.doesNotMatch(session, /role:\s*["']admin["']/);
});

test("forged learner roles or membership fields cannot grant administrator permission", () => {
  assert.match(learnerSchema, /role TEXT NOT NULL DEFAULT 'student' CHECK \(role IN \('student','mentor'\)\)/);
  assert.match(helper, /export async function requirePlatformAdmin\(\)/);
  const helperCode = helper.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(helperCode, /role\s*===\s*["']admin|membershipRole|organizationId|activeMembershipId/);
  assert.match(helper, /FROM dataquest\.dq_platform_admin_grants g[\s\S]*WHERE g\.learner_id = \$1 AND g\.revoked_at IS NULL/);
});
