import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mentorApi = readFileSync(new URL("../src/app/api/mentor/route.ts", import.meta.url), "utf8");
const mentorPage = readFileSync(new URL("../src/app/mentor/page.tsx", import.meta.url), "utf8");
const portfolio = readFileSync(new URL("../src/components/ProjectWorkspace.tsx", import.meta.url), "utf8");
const retentionMigration = readFileSync(new URL("../db/migrations/006_retain_project_reviews_on_mentor_delete.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("mentor GET omits pending student details and keeps assigned learners scoped", () => {
  assert.match(mentorApi, /a\.mentor_id=\$1 AND a\.organization_id=\$2 AND a\.mentor_membership_id=\$3/);
  assert.match(mentorApi, /a\.mentor_id=\$1 AND a\.organization_id IS NULL/);
  assert.doesNotMatch(mentorApi, /account_status='pending'/);
  assert.doesNotMatch(mentorApi, /pending:\s*pending\.rows/);
  assert.doesNotMatch(mentorApi, /SELECT id,email,full_name,phone,created_at/);
});

test("mentor account approval is explicitly rejected", () => {
  assert.match(mentorApi, /body\.action === "approve"/);
  assert.match(mentorApi, /Account approval is unavailable to mentor accounts/);
  assert.doesNotMatch(mentorApi, /SET account_status='active'/);
  assert.doesNotMatch(mentorPage, /Student account requests|Approve <Check|action:"approve"/);
});

test("mentor notes require an assigned active learner and use session identity transactionally", () => {
  assert.match(mentorApi, /resolveProjectScope\(client, user, "mentor", "update", organizationContext\)/);
  assert.match(mentorApi, /a\.mentor_id=\$2/);
  assert.match(mentorApi, /FOR SHARE OF l,a,lm,o/);
  assert.match(mentorApi, /\[learnerEmail, scope\.accountId, scope\.organizationId, scope\.membershipId\]/);
  assert.match(mentorApi, /\[target\.rows\[0\]\.id, user\.email, note\]/);
  assert.match(mentorApi, /target\.rows\[0\]\.learner_membership_id,scope\.membershipId,scope\.accountId,target\.rows\[0\]\.assignment_id/);
  assert.match(mentorApi, /Learner is unavailable/);
  assert.match(mentorApi, /BEGIN/);
  assert.match(mentorApi, /COMMIT/);
});

test("Portfolio renders a provided demo URL while retaining repository and feedback", () => {
  assert.match(portfolio, /version\.demoUrl && <a className="text-link" href=\{version\.demoUrl\}/);
  assert.match(portfolio, /href=\{version\.githubUrl\}/);
  assert.match(portfolio, /version\.reviews\.map/);
});

test("migration 006 prevents mentor deletion from cascading project reviews", () => {
  assert.match(retentionMigration, /DROP CONSTRAINT IF EXISTS dq_project_reviews_mentor_id_fkey/);
  assert.match(retentionMigration, /ON DELETE RESTRICT/);
  assert.match(schema, /dq_project_reviews_mentor_id_restrict_fk FOREIGN KEY \(mentor_id\)[\s\S]*ON DELETE RESTRICT/);
});
