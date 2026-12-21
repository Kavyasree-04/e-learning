import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeLoginIdentifier,
  normalizeStudentEmail,
  normalizeStudentPhone,
  validateStudentRegistration,
} from "../src/lib/student-registration.ts";

const requestAccount = readFileSync(
  new URL("../src/app/api/auth/request-account/route.ts", import.meta.url),
  "utf8"
);
const login = readFileSync(
  new URL("../src/app/api/auth/login/route.ts", import.meta.url),
  "utf8"
);
const mentor = readFileSync(
  new URL("../src/app/api/mentor/route.ts", import.meta.url),
  "utf8"
);
const requestAccessPage = readFileSync(
  new URL("../src/app/student/request-access/page.tsx", import.meta.url),
  "utf8"
);

test("phone/email helper functions normalize valid student input and reject invalid entries", () => {
  assert.equal(normalizeStudentEmail(" Student@Example.COM "), "student@example.com");
  assert.equal(normalizeStudentPhone("+91 (994) 960-6240"), "+919949606240");
  assert.equal(normalizeStudentPhone("5551234567"), null);
  assert.deepEqual(normalizeLoginIdentifier("+1 (555) 123-4567"), {
    email: null,
    phone: "+15551234567",
  });
  const candidate = {
    fullName: " Student Example ",
    email: "Student@Example.com",
    phone: "+1 555 123 4567",
    password: "a sufficiently long passphrase",
  };
  assert.deepEqual(validateStudentRegistration(candidate), {
    fullName: "Student Example",
    email: "student@example.com",
    phone: "+15551234567",
    password: candidate.password,
  });
  assert.equal(validateStudentRegistration({ ...candidate, role: "mentor" }), null);
});

test("request-account enforces validation, hashes password, creates pending student only, and blocks duplicates", () => {
  assert.match(requestAccount, /name\.length\s*<\s*2/);
  assert.match(requestAccount, /password\.length\s*<\s*12/);
  assert.match(requestAccount, /status:\s*400/);
  assert.match(requestAccount, /hashPassword\(password\)/);
  assert.match(
    requestAccount,
    /INSERT INTO dataquest\.dq_learners\(email,full_name,phone,role,password_hash,account_status\) VALUES\(\$1,\$2,\$3,'student',\$4,'pending'\)/
  );
  assert.doesNotMatch(requestAccount, /'mentor'|'active'/);
  assert.match(requestAccount, /code\s*===\s*"23505"[\s\S]*status:\s*409/);
  assert.match(requestAccount, /status:\s*201/);
  assert.match(requestAccessPage, /\/api\/auth\/request-account/);
});

test("pending accounts cannot sign in until an authenticated mentor approves them", () => {
  assert.match(login, /user\.account_status\s*!==\s*"active"/);
  assert.match(login, /user\.role\s*!==\s*role/);
  assert.match(mentor, /WHERE role = 'student' AND account_status = 'pending'/);
  assert.match(mentor, /if \(user\?\.role !== "mentor"\)/);
  assert.match(mentor, /if \(body\.action === "approve"\)/);
  assert.match(
    mentor,
    /UPDATE dataquest\.dq_learners[\s\S]*SET account_status = 'active'[\s\S]*WHERE id = \$1 AND role = 'student' AND account_status = 'pending'/
  );
});
