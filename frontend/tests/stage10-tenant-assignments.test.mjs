import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../db/migrations/012_tenant_safe_assignments.sql", import.meta.url), "utf8");
const tenancyMigration = readFileSync(new URL("../db/migrations/009_organization_tenancy.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("legacy assignments remain null-scoped, unique by account pair, and retain legacy role checks", () => {
  assert.match(tenancyMigration, /organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL/);
  assert.match(migration, /dq_mentor_assignments_legacy_pair_unique[\s\S]*\(mentor_id, learner_id\)[\s\S]*WHERE organization_id IS NULL/);
  assert.match(migration, /DROP CONSTRAINT IF EXISTS dq_mentor_assignment_unique/);
  const legacyFunction = migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION dataquest.enforce_project_assignment_roles"), migration.indexOf("DROP TRIGGER IF EXISTS dq_mentor_assignment_roles"));
  assert.match(legacyFunction, /NEW\.organization_id IS NOT NULL/);
  assert.match(legacyFunction, /id = NEW\.mentor_id AND role = 'mentor'/);
  assert.match(legacyFunction, /id = NEW\.learner_id AND role = 'student' AND account_status = 'active'/);
});

test("organization assignments bind both membership IDs to their account IDs and one organization", () => {
  assert.match(migration, /mm\.id = NEW\.mentor_membership_id[\s\S]*mm\.organization_id = NEW\.organization_id[\s\S]*mm\.learner_id = NEW\.mentor_id/);
  assert.match(migration, /lm\.id = NEW\.learner_membership_id[\s\S]*lm\.organization_id = NEW\.organization_id[\s\S]*lm\.learner_id = NEW\.learner_id/);
  assert.match(migration, /WHERE o\.id = NEW\.organization_id/);
  assert.match(migration, /FOR SHARE OF o, mm, lm, mentor_account, learner_account/);
  assert.match(tenancyMigration, /FOREIGN KEY \(mentor_membership_id, organization_id, mentor_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships/);
  assert.match(tenancyMigration, /FOREIGN KEY \(learner_membership_id, organization_id, learner_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships/);
});

test("tenant assignments require exact roles, active memberships, active accounts, and approved organization", () => {
  assert.match(migration, /mentor_membership_role IS DISTINCT FROM 'mentor'/);
  assert.match(migration, /learner_membership_role IS DISTINCT FROM 'student'/);
  assert.match(migration, /mentor_membership_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /learner_membership_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /organization_status IS DISTINCT FROM 'approved'/);
  assert.match(migration, /mentor_account_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /learner_account_status IS DISTINCT FROM 'active'/);
});

test("partial tenant references are rejected and legacy rows cannot be retroactively mapped", () => {
  assert.match(tenancyMigration, /\(organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL\) OR\s+\(organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL\)/);
  assert.match(migration, /Tenant assignment references must be provided together/);
  assert.match(migration, /OLD\.organization_id IS NULL AND NEW\.organization_id IS NOT NULL/);
});

test("tenant uniqueness rejects duplicates within one organization but permits the same pair across organizations", () => {
  assert.match(migration, /dq_mentor_assignments_tenant_pair_unique[\s\S]*\(organization_id, mentor_id, learner_id\)[\s\S]*WHERE organization_id IS NOT NULL/);
  assert.match(migration, /dq_mentor_assignments_legacy_pair_unique[\s\S]*WHERE organization_id IS NULL/);
});

test("tenant assignment identity cannot be retargeted and scheduling identity key is retained", () => {
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_assignment_identity_unique[\s\S]*\(id, mentor_id, learner_id\)/);
  assert.match(migration, /CREATE TRIGGER dq_assignment_identity_immutable/);
  assert.match(migration, /Tenant assignment identity is immutable/);
  assert.doesNotMatch(migration, /DELETE FROM dataquest\.dq_(conversations|messages|mentor_sessions|project_reviews)|UPDATE dataquest\.dq_(conversations|messages|mentor_sessions|project_reviews)/);
});

test("schema snapshot contains the exact migration 012 definition", () => {
  const marker = "-- Stage 10I tenant-safe assignments (migration 012).";
  const at = schema.lastIndexOf(marker);
  assert.notEqual(at, -1);
  const nextMarker = schema.indexOf("-- Stage 10K tenant-aware progress and XP (migration 013).", at);
  assert.equal(schema.slice(at + marker.length, nextMarker < 0 ? undefined : nextMarker).replace(/\r\n/g, "\n").trim(), migration.replace(/\r\n/g, "\n").trim());
});
