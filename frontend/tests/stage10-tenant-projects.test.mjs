import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const migration = read("db/migrations/015_tenant_projects_reviews.sql");
const schema = read("db/schema.sql");
const student = read("src/app/api/projects/route.ts");
const mentor = read("src/app/api/mentor/projects/route.ts");
const scope = read("src/lib/project-scope.ts");

test("legacy records remain null-scoped and migration does not backfill or rewrite history", () => {
  assert.match(migration, /organization_id IS NULL AND learner_membership_id IS NULL/);
  assert.doesNotMatch(migration, /UPDATE\s+dataquest\.dq_project_(submissions|submission_versions|reviews)/i);
  assert.match(student, /s\.organization_id IS NULL AND s\.learner_membership_id IS NULL/);
  assert.match(mentor, /a\.organization_id IS NULL AND a\.mentor_membership_id IS NULL/);
});

test("tenant submissions and versions are bound to the owning student membership", () => {
  assert.match(migration, /FOREIGN KEY \(learner_membership_id, organization_id, learner_id\)[\s\S]*dq_organization_memberships/);
  assert.match(migration, /FOREIGN KEY \(submission_id, organization_id, learner_membership_id, learner_id\)[\s\S]*dq_project_submissions/);
  assert.match(migration, /membership_role IS DISTINCT FROM 'student'/);
  assert.match(migration, /membership_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /organization_status IS DISTINCT FROM 'approved'/);
  assert.match(migration, /enforce_project_version_ownership/);
  assert.match(migration, /Project version must match its submission ownership/);
  assert.match(student, /s\.learner_id=\$1 AND s\.organization_id=\$2 AND s\.learner_membership_id=\$3/);
});

test("tenant and legacy project uniqueness are separated without backfilling", () => {
  assert.match(migration, /DROP CONSTRAINT IF EXISTS dq_project_submission_per_learner/);
  assert.match(migration, /dq_project_submissions_legacy_learner_project_unique[\s\S]*WHERE organization_id IS NULL/);
  assert.match(migration, /dq_project_submissions_tenant_member_project_unique[\s\S]*WHERE organization_id IS NOT NULL/);
});

test("authenticated scope derives membership, role and organization from the session", () => {
  assert.match(scope, /s\.token_hash=\$1 AND s\.learner_id=\$2 AND s\.expires_at>now\(\)/);
  assert.match(scope, /m\.id=\$1 AND m\.learner_id=\$2 AND m\.status='active'/);
  assert.match(scope, /m\.role=\$3 AND o\.status='approved'/);
  assert.match(scope, /FOR \$\{lock\.toUpperCase\(\)\} OF s, l/);
});

test("student writes validate course project and persist tenant version atomically", () => {
  assert.match(student, /isTrustedOrigin\(request\.headers\.get\("origin"\)\)/);
  assert.match(student, /readJsonObject\(request, 16 \* 1024\)/);
  assert.match(student, /findProject\(body\.projectId\)/);
  assert.match(student, /resolveProjectScope\(client, user, "student", "update", organizationContext\)/);
  assert.match(student, /ON CONFLICT \(organization_id, learner_membership_id, project_day\)/);
  assert.match(student, /current_version\+1|current_version=\$2/);
  assert.match(student, /learner_membership_id,learner_id\)/);
  assert.match(student, /await client\.query\("COMMIT"\)/);
  assert.doesNotMatch(student, /body\.(?:learnerId|accountId|organizationId|membershipRole|status)/);
});

test("mentor queue and reviews require the active assigned mentor membership", () => {
  assert.match(mentor, /resolveProjectScope\(client, user, "mentor", "share", organizationContext/);
  assert.match(mentor, /a\.organization_id=\$2 AND a\.mentor_membership_id=\$3/);
  assert.match(mentor, /a\.learner_membership_id=s\.learner_membership_id/);
  assert.match(mentor, /learner_membership\.role='student' AND learner_membership\.status='active'/);
  assert.match(mentor, /organization\.status='approved'/);
  assert.match(mentor, /resolveProjectScope\(client, user, "mentor", "update", organizationContext\)/);
  assert.match(mentor, /FOR UPDATE OF s,a/);
  assert.match(mentor, /assignment_id\)/);
  assert.doesNotMatch(mentor, /body\.(?:mentorId|learnerId|accountId|organizationId|membershipRole)/);
});

test("reviews reference the exact tenant submission version and assignment", () => {
  assert.match(migration, /FOREIGN KEY \(submission_id, submission_version_id, organization_id, learner_membership_id, learner_id\)[\s\S]*dq_project_submission_versions/);
  assert.match(migration, /FOREIGN KEY \(assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id\)[\s\S]*dq_mentor_learner_assignments/);
  assert.match(migration, /mentor_role IS DISTINCT FROM 'mentor'/);
  assert.match(migration, /NEW\.learner_id=submission_learner/);
  assert.match(migration, /Mentor is not assigned to this learner in the active organization/);
});

test("schema snapshot includes migration 015 verbatim", () => {
  const marker = "-- Stage 10M tenant-aware projects and mentor reviews (migration 015).";
  assert.ok(schema.includes(marker));
  const markerIndex = schema.lastIndexOf(marker);
  const afterMarker = schema.slice(markerIndex + marker.length).replace(/^\r?\n/, "");
  const nextMarker = "-- Stage 10N tenant-aware mentor dashboard and notes (migration 016).";
  const appended = afterMarker.split(nextMarker)[0];
  assert.equal(appended.replace(/\r\n/g, "\n").trim(), migration.replace(/\r\n/g, "\n").trim());
});
