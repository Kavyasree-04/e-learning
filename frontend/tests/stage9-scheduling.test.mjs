import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getLocalTimeCandidates,
  hasOnlyKeys,
  resolveLocalDateTime,
  validateBooking,
} from "../src/lib/scheduling.ts";

const migration = readFileSync(new URL("../db/migrations/008_mentor_scheduling.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const collectionRoute = readFileSync(new URL("../src/app/api/sessions/route.ts", import.meta.url), "utf8");
const itemRoute = readFileSync(new URL("../src/app/api/sessions/[sessionId]/route.ts", import.meta.url), "utf8");
const ui = readFileSync(new URL("../src/components/SessionsPanel.tsx", import.meta.url), "utf8");
const studentDashboard = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
const mentorDashboard = readFileSync(new URL("../src/app/mentor/page.tsx", import.meta.url), "utf8");

const fixedNow = Date.parse("2026-01-01T00:00:00.000Z");

test("strict local time parsing validates calendar dates and IANA time zones", () => {
  assert.equal(resolveLocalDateTime("2026-02-30T10:00", "UTC").ok, false);
  assert.equal(resolveLocalDateTime("2026-02-28 10:00", "UTC").ok, false);
  assert.equal(resolveLocalDateTime("2026-02-28T10:00", "Mars/Olympus").ok, false);
  assert.equal(resolveLocalDateTime("2026-02-28T10:00", "UTC").ok, true);
});

test("DST gaps are rejected and ambiguous wall times require an explicit offset", () => {
  const gap = getLocalTimeCandidates("2026-03-08T02:30", "America/New_York");
  assert.equal(gap.ok, false);
  if (!gap.ok) assert.equal(gap.error, "nonexistent_local_time");

  const overlap = getLocalTimeCandidates("2026-11-01T01:30", "America/New_York");
  assert.equal(overlap.ok, true);
  if (overlap.ok) {
    assert.deepEqual(overlap.candidates.map((candidate) => candidate.offset), ["-04:00", "-05:00"]);
    assert.equal(resolveLocalDateTime("2026-11-01T01:30", "America/New_York").ok, false);
    assert.equal(resolveLocalDateTime("2026-11-01T01:30", "America/New_York", "-04:00").ok, true);
    assert.equal(resolveLocalDateTime("2026-11-01T01:30", "America/New_York", "-06:00").ok, false);
  }
});

test("booking duration, lead time, horizon, HTTPS links, and UTC end calculation are validated", () => {
  const base = { localStart: "2026-01-01T00:15", timeZone: "UTC", durationMinutes: 45 };
  const exactLead = validateBooking(base, fixedNow);
  assert.equal(exactLead.ok, true);
  if (exactLead.ok) {
    assert.equal(exactLead.startsAt, "2026-01-01T00:15:00.000Z");
    assert.equal(exactLead.endsAt, "2026-01-01T01:00:00.000Z");
  }
  assert.equal(validateBooking({ ...base, durationMinutes: 20 }, fixedNow).ok, false);
  assert.equal(validateBooking({ ...base, localStart: "2026-01-01T00:14" }, fixedNow).ok, false);
  assert.equal(validateBooking({ ...base, localStart: "2026-04-02T00:00" }, fixedNow).ok, false);
  assert.equal(validateBooking({ ...base, meetingUrl: "http://meet.example" }, fixedNow).ok, false);
  assert.equal(validateBooking({ ...base, meetingUrl: "https://user:pass@meet.example" }, fixedNow).ok, false);
  const validLink = validateBooking({ ...base, meetingUrl: "https://meet.example/room" }, fixedNow);
  assert.equal(validLink.ok, true);
});

test("input allowlists and API routes prevent forged participant identity or arbitrary status", () => {
  assert.equal(hasOnlyKeys({ action: "cancel", status: "completed" }, ["action"]), false);
  assert.match(collectionRoute, /currentUser\(\)/);
  assert.match(collectionRoute, /currentOrganizationContext\(\)/);
  assert.match(collectionRoute, /resolveProjectScope\(client,user,"mentor","share",context\)/);
  assert.match(collectionRoute, /WHERE a\.id=\$1 AND a\.organization_id=\$2 AND a\.mentor_id=\$3 AND a\.mentor_membership_id=\$4/);
  assert.match(collectionRoute, /learner\.role='student' AND learner\.account_status='active'/);
  assert.match(itemRoute, /resolveProjectScope\(client,user,role,"share",organizationContext\)/);
  assert.match(itemRoute, /s\.\$\{membership\}=\$3 AND s\.\$\{account\}=\$1/);
  assert.match(itemRoute, /resolveProjectScope\(client,user,"mentor","share",organizationContext\)/);
  assert.doesNotMatch(collectionRoute, /body\.(mentorId|learnerId|role|status)/);
  assert.doesNotMatch(itemRoute, /body\.(mentorId|learnerId|role|status)/);
  assert.match(itemRoute, /body\.action!=="cancel"&&body\.action!=="complete"&&body\.action!=="reschedule"/);
});

test("state-changing requests validate Origin before bounded JSON parsing", () => {
  const post = collectionRoute.slice(collectionRoute.indexOf("export async function POST"));
  const patch = itemRoute.slice(itemRoute.indexOf("export async function PATCH"));
  for (const handler of [post, patch]) {
    assert.ok(handler.indexOf("isTrustedOrigin") < handler.indexOf("readJsonObject"));
    assert.match(handler, /readJsonObject\(request,\s*8\s*\*\s*1024\)/);
    assert.match(handler, /hasOnlyKeys\(body,\s*allowed\)/);
  }
});

test("session migration uses assignment-consistent identities and database-level overlap constraints", () => {
  for (const source of [migration, schema]) {
    assert.match(source, /CREATE EXTENSION IF NOT EXISTS btree_gist/);
    assert.match(source, /FOREIGN KEY \(assignment_id, mentor_id, learner_id\)[\s\S]*?REFERENCES dataquest\.dq_mentor_learner_assignments\(id, mentor_id, learner_id\) ON DELETE RESTRICT/);
    assert.match(source, /EXCLUDE USING gist \(mentor_id WITH =, tstzrange\(starts_at, ends_at, '\[\)'\) WITH &&\)/);
    assert.match(source, /EXCLUDE USING gist \(learner_id WITH =, tstzrange\(starts_at, ends_at, '\[\)'\) WITH &&\)/);
    assert.match(source, /WHERE \(status = 'scheduled'\)/);
    assert.match(source, /duration_minutes IN \(15, 30, 45, 60\)/);
    assert.match(source, /ends_at = starts_at \+ duration_minutes \* interval '1 minute'/);
  }
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_assignment_identity_unique/);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OR DELETE ON dataquest\.dq_mentor_session_events/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OR DELETE ON dataquest\.dq_mentor_sessions/);
});

test("concurrent conflict errors are handled and rescheduling/cancellation are transactional", () => {
  assert.match(collectionRoute, /"23P01"/);
  assert.match(collectionRoute, /EXCLUDE|scheduled session/);
  assert.match(collectionRoute, /await client\.query\("BEGIN"\)/);
  assert.match(itemRoute, /await client\.query\("BEGIN"\)/);
  assert.match(itemRoute, /FOR UPDATE OF s/);
  assert.match(itemRoute, /"23P01"/);
  assert.match(itemRoute, /SET status='cancelled'/);
  assert.match(itemRoute, /SET status='completed'/);
  assert.match(migration, /WHERE \(status = 'scheduled'\)/);
  assert.match(migration, /tstzrange\(starts_at, ends_at, '\[\)'\)/);
});

test("dashboards expose role-appropriate session panels and the mentor placeholder is gone", () => {
  assert.match(studentDashboard, /SessionsPanel role="student"/);
  assert.match(studentDashboard, /sessions:"Sessions"/);
  assert.match(mentorDashboard, /SessionsPanel role="mentor"/);
  assert.doesNotMatch(mentorDashboard, /Schedule sessions for your cohort/);
  assert.match(ui, /role === "mentor" && showForm/);
  assert.match(ui, /role === "mentor" && session\.status === "scheduled"/);
  assert.match(ui, /session\.status/);
  assert.match(ui, /Open meeting link/);
  assert.match(ui, /Refresh/);
});
