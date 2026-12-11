import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getLocalTimeCandidates, validateBooking } from "../src/lib/scheduling.ts";

const collection = readFileSync(new URL("../src/app/api/sessions/route.ts", import.meta.url), "utf8");
const item = readFileSync(new URL("../src/app/api/sessions/[sessionId]/route.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../db/migrations/018_tenant_mentor_scheduling.sql", import.meta.url), "utf8");
const schedulingMigration = readFileSync(new URL("../db/migrations/008_mentor_scheduling.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("session APIs derive role, identity, organization, and membership from authenticated context", () => {
  for (const route of [collection, item]) {
    assert.match(route, /currentOrganizationContext\(\)/);
    assert.match(route, /resolveProjectScope\(client/);
    assert.doesNotMatch(route, /body\.(organizationId|mentorId|learnerId|membershipId|role|status)/);
  }
  assert.match(collection, /scope\.kind === "tenant"/);
  assert.match(item, /scope\.kind === "tenant"/);
});

test("legacy sessions are explicitly null-scoped and isolated from tenant session queries", () => {
  assert.match(collection, /organization_id IS NULL AND \$\{alias\}\.mentor_membership_id IS NULL/);
  assert.match(collection, /assignmentAlias\}\.learner_membership_id IS NULL/);
  assert.match(item, /s\.organization_id IS NULL AND s\.mentor_membership_id IS NULL AND s\.learner_membership_id IS NULL/);
  assert.match(migration, /UPDATE dataquest\.dq_mentor_sessions s[\s\S]*a\.organization_id IS NOT NULL/);
  assert.match(migration, /UPDATE dataquest\.dq_mentor_session_events e[\s\S]*s\.organization_id IS NOT NULL/);
});

test("tenant sessions must match same-organization mentor and learner assignment memberships", () => {
  assert.match(collection, /a\.mentor_id=\$3 AND a\.mentor_membership_id=\$4/);
  assert.match(collection, /mm\.role='mentor' AND mm\.status='active'/);
  assert.match(collection, /lm\.role='student' AND lm\.status='active'/);
  assert.match(item, /a\.\$\{membership\}=\$3 AND a\.\$\{account\}=\$1/);
  assert.match(migration, /dq_mentor_session_tenant_assignment_fk[\s\S]*organization_id,mentor_membership_id,learner_membership_id,mentor_id,learner_id/);
  assert.match(migration, /organization_status IS DISTINCT FROM 'approved'/);
});

test("tenant and legacy event histories are scoped to the authorized session identity", () => {
  assert.match(item, /FROM dataquest\.dq_mentor_session_events[\s\S]*organization_id IS NOT DISTINCT FROM \$2::uuid/);
  assert.match(item, /mentor_membership_id IS NOT DISTINCT FROM \$3::uuid AND learner_membership_id IS NOT DISTINCT FROM \$4::uuid/);
  assert.match(migration, /dq_mentor_session_event_tenant_session_fk/);
  assert.match(migration, /dq_mentor_session_event_actor_membership_fk/);
  assert.match(migration, /actor_membership_id IS DISTINCT FROM session_mentor_membership/);
});

test("create, reschedule, cancel, complete, and event append remain transactional and scoped", () => {
  assert.match(collection, /await client\.query\("BEGIN"\)/);
  assert.match(collection, /INSERT INTO dataquest\.dq_mentor_session_events/);
  assert.match(collection, /organization_id,mentor_membership_id,learner_membership_id,actor_membership_id/);
  for (const action of ["cancel", "complete", "reschedule"]) assert.ok(item.includes(`body.action==="${action}"`));
  assert.match(item, /FOR UPDATE OF s/);
  assert.match(item, /FOR SHARE OF a,o,mm,lm,m,l/);
  assert.match(item, /INSERT INTO dataquest\.dq_mentor_session_events/);
  assert.match(item, /organization_id,mentor_membership_id,learner_membership_id,actor_membership_id/);
  assert.match(item, /"23P01"/);
});

test("existing scheduling rules still reject invalid time zones, DST gaps, and overlaps", () => {
  assert.equal(getLocalTimeCandidates("2026-03-08T02:30", "America/New_York").ok, false);
  assert.equal(validateBooking({ localStart: "2026-01-01T00:15", timeZone: "UTC", durationMinutes: 45 }, Date.parse("2026-01-01T00:00:00Z")).ok, true);
  assert.match(schedulingMigration, /EXCLUDE USING gist \(mentor_id WITH =, tstzrange\(starts_at, ends_at, '\[\)'\) WITH &&\)/);
  assert.match(schedulingMigration, /EXCLUDE USING gist \(learner_id WITH =, tstzrange\(starts_at, ends_at, '\[\)'\) WITH &&\)/);
  assert.match(migration, /FOR SHARE OF a,mentor,learner/);
});

test("database migration preserves historical guards and is mirrored in schema.sql", () => {
  assert.match(migration, /DROP TRIGGER IF EXISTS dq_mentor_session_write_guard/);
  assert.match(migration, /DROP TRIGGER IF EXISTS dq_mentor_session_event_guard/);
  assert.match(migration, /CREATE TRIGGER dq_mentor_session_write_guard[\s\S]*CREATE TRIGGER dq_mentor_session_event_guard/);
  const marker = "-- Stage 10Q tenant-aware mentor scheduling (migration 018).";
  const at = schema.lastIndexOf(marker);
  assert.notEqual(at, -1);
  const nextMarker = schema.indexOf("-- Stage 11B Platform Administrator authorization (migration 019).", at + marker.length);
  assert.notEqual(nextMarker, -1);
  assert.equal(schema.slice(at + marker.length, nextMarker).trim(), migration.trim());
});
