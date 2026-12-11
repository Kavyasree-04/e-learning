import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeLoginIdentifier, normalizeStudentEmail, normalizeStudentPhone, validateStudentRegistration } from "../src/lib/student-registration.ts";

const registration = readFileSync(new URL("../src/app/api/auth/register/route.ts", import.meta.url), "utf8");
const review = readFileSync(new URL("../src/app/api/admin/student-registrations/route.ts", import.meta.url), "utf8");
const login = readFileSync(new URL("../src/app/api/auth/login/route.ts", import.meta.url), "utf8");
const auth = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
const adminHelper = readFileSync(new URL("../src/lib/platform-admin.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../db/migrations/020_student_registration_approval.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("registration validation normalizes email and international phone and rejects unexpected fields", () => {
  assert.equal(normalizeStudentEmail(" Student@Example.COM "), "student@example.com");
  assert.equal(normalizeStudentPhone("+1 (555) 123-4567"), "+15551234567");
  assert.equal(normalizeStudentPhone("5551234567"), null);
  assert.deepEqual(normalizeLoginIdentifier("+1 (555) 123-4567"), { email: null, phone: "+15551234567" });
  const candidate = { fullName: " Student Example ", email: "Student@Example.com", phone: "+1 555 123 4567", password: "a sufficiently long passphrase" };
  assert.deepEqual(validateStudentRegistration(candidate), { fullName: "Student Example", email: "student@example.com", phone: "+15551234567", password: candidate.password });
  assert.equal(validateStudentRegistration({ ...candidate, role: "mentor" }), null);
});

test("registration validates an exact allowlist, uses CSRF, bounded JSON, and rate limits", () => {
  assert.ok(registration.indexOf("if (!isTrustedOrigin") < registration.indexOf("readJsonObject(req"));
  assert.match(registration, /readJsonObject\(req, 8 \* 1024\)/);
  assert.match(registration, /checkRateLimits/);
  assert.match(registration, /validateStudentRegistration/);
  assert.match(registration, /hashPassword\(registration\.password\)/);
  assert.match(registration, /student-registration:\$\{registration\.email\}/);
  assert.match(registration, /student-registration:\$\{registration\.phone\}/);
  assert.match(registration, /INSERT INTO dataquest\.dq_learners[\s\S]*'student'[\s\S]*'pending'/);
  assert.match(registration, /INSERT INTO dataquest\.dq_student_registration_requests[\s\S]*'pending'/);
  assert.doesNotMatch(registration, /body\.(?:learnerId|accountId|organizationId|role|status)/);
  assert.match(registration, /If your details are eligible, the company administrator will review the request/);
});

test("approval and rejection require the active Platform Administrator grant and strict decision input", () => {
  assert.ok(review.indexOf("if (!isTrustedOrigin") < review.indexOf("readJsonObject(req"));
  assert.match(review, /requirePlatformAdmin\(\)/);
  assert.match(review, /Object\.keys\(body\)\.sort\(\)\.join\(","\) !== "decision,registrationId"/);
  assert.match(review, /FOR SHARE OF g, l/);
  assert.match(review, /FOR UPDATE OF r, l/);
  assert.match(review, /row\.learner_id === admin\.id/);
  assert.match(review, /WHERE status = 'approved'[\s\S]*FOR SHARE/);
  assert.match(review, /organizations\.rowCount !== 1/);
  assert.match(review, /SET account_status = 'active'/);
  assert.match(review, /SET account_status = 'rejected'/);
  assert.match(review, /'student','active',now\(\)/);
  assert.match(review, /reviewed_by_learner_id = \$2/);
  assert.match(review, /\[body\.decision, admin\.id, row\.learner_id\]/);
  assert.doesNotMatch(review, /body\.(?:learnerId|accountId|organizationId|mentorId|reviewedBy)/);
  assert.match(adminHelper, /g\.learner_id = \$1 AND g\.revoked_at IS NULL/);
});

test("email verification remains independent and registration decisions are audited", () => {
  assert.match(migration, /email_verified_at TIMESTAMPTZ/);
  assert.match(migration, /dq_learners_normalized_email_unique/);
  assert.match(migration, /dq_learners_normalized_phone_unique/);
  assert.match(migration, /Duplicate normalized account emails must be reviewed/);
  assert.match(migration, /Duplicate normalized account phones must be reviewed/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS dataquest\.dq_student_registration_events/);
  assert.match(migration, /actor_source IN \('public_registration', 'platform_admin'\)/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON dataquest\.dq_student_registration_events/);
  assert.match(migration, /active platform administrator/);
  assert.doesNotMatch(migration, /UPDATE\s+dataquest\.dq_learners/i);
  assert.doesNotMatch(migration, /INSERT\s+INTO\s+dataquest\.dq_learners/i);
  const marker = "-- Stage 11F student registration approval (migration 020).";
  const start = schema.indexOf(marker);
  assert.notEqual(start, -1);
  assert.equal(schema.slice(start).replace(/^\s*--.*$/gm, "").replace(/\s+/g, " ").trim(),
    migration.replace(/^\s*--.*$/gm, "").replace(/\s+/g, " ").trim());
});

test("pending and rejected accounts cannot authenticate; login supports registered email or phone", () => {
  assert.match(login, /normalizeLoginIdentifier/);
  assert.match(login, /lower\(btrim\(email\)\)=\$1/);
  assert.match(login, /regexp_replace\(phone/);
  assert.match(login, /user\.account_status !== "active"/);
  assert.match(auth, /l\.account_status='active'/);
});
