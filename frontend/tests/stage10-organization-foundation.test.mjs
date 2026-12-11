import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../db/migrations/009_organization_tenancy.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("organizations have constrained lifecycle, normalized unique slugs, and no assumed approver", () => {
  assert.match(migration, /status TEXT NOT NULL DEFAULT 'pending'\s+CHECK \(status IN \('pending', 'approved', 'suspended'\)\)/);
  assert.match(migration, /slug TEXT NOT NULL UNIQUE CHECK \([\s\S]*slug = lower\(slug\)[\s\S]*\)/);
  assert.match(migration, /approved_at TIMESTAMPTZ/);
  assert.match(migration, /approval_reference TEXT/);
  assert.doesNotMatch(migration, /approved_by|approver_id|administrator_id/i);
});

test("domain claims use normalized IDNA ASCII, hashed challenges, expiry, and a concurrency-safe global active-claim index", () => {
  assert.match(migration, /normalized_domain TEXT NOT NULL CHECK/);
  assert.match(migration, /normalized_domain = lower\(normalized_domain\)/);
  assert.match(migration, /challenge_hash TEXT/);
  assert.match(migration, /challenge_hash IS NULL OR challenge_hash ~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(migration, /challenge_expires_at TIMESTAMPTZ/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS dq_organization_domains_active_claim_unique[\s\S]*ON dataquest\.dq_organization_domains \(normalized_domain\)[\s\S]*WHERE claim_status <> 'released'/);
  assert.match(migration, /last_reverified_at TIMESTAMPTZ/);
  assert.match(migration, /reverification_due_at TIMESTAMPTZ/);
  assert.match(migration, /claim_status <> 'verified' OR\s+\(verified_at IS NOT NULL AND last_verified_at IS NOT NULL\)/);
  assert.doesNotMatch(migration, /challenge_token|raw_token/i);
});

test("membership uniqueness, roles, statuses, timestamps, and foreign keys are constrained", () => {
  assert.match(migration, /UNIQUE \(organization_id, learner_id\)/);
  assert.match(migration, /role TEXT NOT NULL CHECK \(role IN \('student', 'mentor'\)\)/);
  assert.match(migration, /status TEXT NOT NULL DEFAULT 'pending' CHECK \(status IN \('pending', 'active', 'revoked'\)\)/);
  assert.match(migration, /REFERENCES dataquest\.dq_organizations\(id\) ON DELETE RESTRICT/);
  assert.match(migration, /REFERENCES dataquest\.dq_learners\(id\) ON DELETE RESTRICT/);
  assert.match(migration, /dq_organization_membership_lifecycle_valid CHECK/);
});

test("assignment columns prepare same-organization account links without mapping legacy assignments", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS organization_id UUID/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS mentor_membership_id UUID/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS learner_membership_id UUID/);
  assert.match(migration, /dq_mentor_assignment_membership_fields_together CHECK/);
  assert.match(migration, /FOREIGN KEY \(mentor_membership_id, organization_id, mentor_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships \(id, organization_id, learner_id\)/);
  assert.match(migration, /FOREIGN KEY \(learner_membership_id, organization_id, learner_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships \(id, organization_id, learner_id\)/);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+dataquest\.dq_organization_memberships[\s\S]*SELECT/i);
  assert.doesNotMatch(migration, /UPDATE\s+dataquest\.dq_mentor_learner_assignments/i);
});

test("migration preserves legacy users and records without destructive table changes", () => {
  assert.doesNotMatch(migration, /\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/i);
  assert.doesNotMatch(migration, /ALTER TABLE dataquest\.dq_(learners|day_progress|xp_awards|quiz_attempts|project_submissions|conversations|messages|mentor_sessions)\b/i);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+dataquest\.dq_organization_memberships/i);
  assert.match(schema, /email TEXT UNIQUE NOT NULL/);
});

test("schema snapshot contains the exact migration 009 definition", () => {
  const marker = "-- Stage 10A organization tenancy foundation (migration 009).";
  const markerAt = schema.lastIndexOf(marker);
  assert.notEqual(markerAt, -1, "schema snapshot is missing migration 009 section");
  const nextMarker = schema.indexOf("-- Stage 10D organization registration attribution (migration 010).", markerAt);
  const schemaSection = schema.slice(markerAt + marker.length, nextMarker < 0 ? undefined : nextMarker).trim().replace(/\r\n/g, "\n");
  const migrationSection = migration.trim().replace(/\r\n/g, "\n");
  assert.equal(schemaSection, migrationSection);
});

test("the additive migration is transaction-wrapped", () => {
  assert.match(migration, /^BEGIN;/);
  assert.match(migration, /COMMIT;\s*$/);
});
