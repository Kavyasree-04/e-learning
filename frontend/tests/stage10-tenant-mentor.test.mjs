import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const api = read("src/app/api/mentor/route.ts");
const scope = read("src/lib/project-scope.ts");
const migration = read("db/migrations/016_tenant_mentor_notes.sql");
const schema = read("db/schema.sql");

test("legacy mentor dashboard remains isolated to legacy assignments, progress and XP", () => {
  assert.match(api, /a\.organization_id IS NULL AND\s+a\.mentor_membership_id IS NULL AND a\.learner_membership_id IS NULL/);
  assert.match(api, /p\.organization_id IS NULL AND p\.learner_membership_id IS NULL/);
  assert.match(api, /x\.organization_id IS NULL AND x\.learner_membership_id IS NULL/);
  assert.match(api, /l\.last_active_at DESC LIMIT 100/);
});

test("tenant dashboard requires assigned learner membership and approved organization", () => {
  assert.match(api, /resolveProjectScope\(client, user, "mentor", "share", organizationContext\)/);
  assert.match(api, /a\.mentor_id=\$1 AND a\.organization_id=\$2 AND a\.mentor_membership_id=\$3/);
  assert.match(api, /learner_membership\.id=a\.learner_membership_id[\s\S]*learner_membership\.role='student' AND learner_membership\.status='active'/);
  assert.match(api, /organization\.status='approved'/);
  assert.match(scope, /m\.role=\$3 AND o\.status='approved'/);
});

test("tenant progress, historical XP and verified XP use the same member and organization", () => {
  const tenantQuery = api.slice(api.indexOf('const result = scope.kind === "tenant"'), api.indexOf(': await client.query('));
  assert.match(tenantQuery, /p\.learner_id=l\.id AND p\.organization_id=a\.organization_id[\s\S]*p\.learner_membership_id=a\.learner_membership_id/);
  assert.match(tenantQuery, /x\.learner_id=l\.id AND x\.organization_id=a\.organization_id[\s\S]*x\.learner_membership_id=a\.learner_membership_id/);
  assert.match(tenantQuery, /MAX\(p\.updated_at\) AS last_active_at/);
  assert.doesNotMatch(tenantQuery, /l\.last_active_at/);
});

test("mentor notes select only the assigned learner in the current scope", () => {
  assert.match(api, /lower\(l\.email\)=\$1/);
  assert.match(api, /a\.organization_id=\$3 AND a\.mentor_membership_id=\$4/);
  assert.match(api, /lm\.role='student' AND lm\.status='active'/);
  assert.match(api, /FOR SHARE OF l,a,lm,o/);
  assert.match(api, /learner is unavailable/i);
  assert.doesNotMatch(api, /body\.(?:learnerId|mentorId|organizationId|membershipRole)/);
});

test("notes use authenticated mentor identity and retain the legacy insert path", () => {
  assert.match(api, /isTrustedOrigin\(request\.headers\.get\("origin"\)\)/);
  assert.match(api, /readJsonObject\(request, 8 \* 1024\)/);
  assert.match(api, /VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8\)/);
  assert.match(api, /\[target\.rows\[0\]\.id,user\.email,note,scope\.organizationId/);
  assert.match(api, /INSERT INTO dataquest\.dq_mentor_notes \(learner_id,mentor_email,note\) VALUES/);
  assert.match(api, /body\.action === "approve"/);
  assert.match(api, /BEGIN/);
  assert.match(api, /COMMIT/);
});

test("note table constraints bind mentor, learner and assignment memberships", () => {
  assert.match(migration, /dq_mentor_note_tenant_fields_together CHECK/);
  assert.match(migration, /FOREIGN KEY \(learner_membership_id, organization_id, learner_id\)/);
  assert.match(migration, /FOREIGN KEY \(mentor_membership_id, organization_id, mentor_id\)/);
  assert.match(migration, /FOREIGN KEY \(assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id\)/);
  assert.match(migration, /mentor_role IS DISTINCT FROM 'mentor'/);
  assert.match(migration, /learner_role IS DISTINCT FROM 'student'/);
  assert.match(migration, /organization_status IS DISTINCT FROM 'approved'/);
  assert.match(migration, /Mentor note ownership is immutable/);
});

test("migration adds tenant support without altering legacy notes and schema mirrors it", () => {
  assert.doesNotMatch(migration, /UPDATE\s+dataquest\.dq_mentor_notes/i);
  const marker = "-- Stage 10N tenant-aware mentor dashboard and notes (migration 016).";
  const markerIndex = schema.lastIndexOf(marker);
  assert.notEqual(markerIndex, -1);
  const nextMarker = schema.indexOf("-- Stage 10P tenant-aware messaging (migration 017).", markerIndex);
  const appended = schema.slice(markerIndex + marker.length, nextMarker).replace(/^\r?\n/, "");
  assert.equal(appended.replace(/\r\n/g, "\n").trim(), migration.replace(/\r\n/g, "\n").trim());
});
