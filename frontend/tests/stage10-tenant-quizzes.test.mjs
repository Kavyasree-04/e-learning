import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const migration = read("db/migrations/014_tenant_quiz_attempts.sql");
const schema = read("db/schema.sql");
const start = read("src/app/api/quiz/start/route.ts");
const result = read("src/app/api/quiz/result/route.ts");
const submit = read("src/app/api/quiz/submit/[attemptId]/route.ts");
const scope = read("src/lib/quiz-scope.ts");

test("migration is additive and preserves legacy attempts as null-scoped", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS organization_id UUID/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS learner_membership_id UUID/);
  assert.doesNotMatch(migration, /UPDATE\s+dataquest\.dq_quiz_attempts/i);
  assert.match(migration, /organization_id IS NULL AND learner_membership_id IS NULL/);
  assert.match(start, /organization_id IS NULL AND learner_membership_id IS NULL/);
});

test("attempt and answer rows have composite membership and attempt ownership", () => {
  assert.match(migration, /FOREIGN KEY \(learner_membership_id, organization_id, learner_id\)[\s\S]*REFERENCES dataquest\.dq_organization_memberships \(id, organization_id, learner_id\)/);
  assert.match(migration, /FOREIGN KEY \(attempt_id, organization_id, learner_membership_id\)[\s\S]*REFERENCES dataquest\.dq_quiz_attempts \(id, organization_id, learner_membership_id\)/);
  assert.match(migration, /actual_role IS DISTINCT FROM 'student'/);
  assert.match(migration, /membership_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /organization_status IS DISTINCT FROM 'approved'/);
});

test("legacy and tenant active attempt uniqueness remain separately enforced", () => {
  assert.match(migration, /one_active_legacy_per_learner_day[\s\S]*organization_id IS NULL/);
  assert.match(migration, /one_active_tenant_per_membership_day[\s\S]*organization_id, learner_membership_id, day_number/);
});

test("quiz scope comes from locked authenticated session and rejects non-student memberships", () => {
  assert.match(scope, /s\.token_hash = \$1 AND s\.learner_id = \$2 AND s\.expires_at > now\(\)/);
  assert.match(scope, /FOR \$\{lock\.toUpperCase\(\)\} OF s, l/);
  assert.match(scope, /currentOrganizationContext\(\)/);
  assert.match(scope, /m\.learner_id = \$2 AND m\.status = 'active'/);
  assert.match(scope, /m\.role = 'student' AND o\.status = 'approved'/);
  assert.match(scope, /active_membership_id\) return row\.role === "student"/);
});

test("start and resume are isolated by active membership and retain randomized server mappings", () => {
  assert.match(start, /resolveQuizScope\(client, user, "update"\)/);
  assert.match(start, /organization_id = \$3 AND learner_membership_id = \$4/);
  assert.match(start, /randomizeOptions\(question\)/);
  assert.match(start, /correct_option_index, option_order, organization_id, learner_membership_id/);
  assert.match(start, /publicQuestions\(fields\.day as number, attemptQuestions\.rows\)/);
  const responseProjection = start.match(/function publicQuestions[\s\S]*?\n}\r?\n/)[0];
  assert.match(responseProjection, /return \{ id: question\.id, question: question\.q, options:/);
  assert.doesNotMatch(responseProjection, /\.a\b|\.e\b|correct_option_index/);
});

test("submission locks and scopes the attempt, grades stored keys, and scopes answer writes", () => {
  assert.match(submit, /resolveQuizScope\(client, user\)/);
  assert.match(submit, /organization_id = \$3 AND learner_membership_id = \$4.*FOR UPDATE/s);
  assert.match(submit, /correct_option_index FROM dataquest\.dq_quiz_attempt_questions/);
  assert.match(submit, /optionIndex === row\.correct_option_index/);
  assert.match(submit, /AND organization_id = \$4 AND learner_membership_id = \$5/);
  assert.match(submit, /COMMIT/);
  assert.doesNotMatch(submit, /correct_option_index\s*[:,}]/);
});

test("result endpoint reads only same-scope attempts and returns safe result fields", () => {
  assert.match(result, /resolveQuizScope\(client, user\)/);
  assert.match(result, /organization_id = \$3 AND learner_membership_id = \$4/);
  assert.match(result, /organization_id IS NULL AND learner_membership_id IS NULL/);
  assert.match(result, /score: row\.score, total: row\.total, percentage:/);
  assert.doesNotMatch(result, /correct_option_index|explanation|answer_key/i);
});

test("schema snapshot contains the migration definition verbatim", () => {
  assert.ok(schema.includes("-- Stage 10L tenant-aware quiz attempt storage (migration 014)."));
  const afterMarker = schema.split(/-- Stage 10L tenant-aware quiz attempt storage \(migration 014\)\.\r?\n/).at(-1);
  const appended = afterMarker.split("-- Stage 10M tenant-aware projects and mentor reviews (migration 015).")[0];
  assert.equal(appended.replace(/\r\n/g, "\n").replace(/\s+$/, ""), migration.replace(/\r\n/g, "\n").replace(/\s+$/, ""));
});
