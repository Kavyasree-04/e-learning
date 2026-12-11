import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const requestRoute = readFileSync(new URL("../src/app/api/auth/request-account/route.ts", import.meta.url), "utf8");
const registrationRoute = readFileSync(new URL("../src/app/api/auth/register/route.ts", import.meta.url), "utf8");
const requestPage = readFileSync(new URL("../src/app/student/request-access/page.tsx", import.meta.url), "utf8");
const loginPage = readFileSync(new URL("../src/app/login/page.tsx", import.meta.url), "utf8");

function sourceFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(?:ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("public account request endpoint is a bounded, rate-limited, non-provisioning response", () => {
  assert.match(requestRoute, /checkRateLimits/);
  assert.match(requestRoute, /readJsonObject\(request, 8 \* 1024\)/);
  assert.match(requestRoute, /isTrustedOrigin/);
  assert.match(requestRoute, /Accounts are provided by your company administrator/);
  assert.match(requestRoute, /Cache-Control.*no-store/);
  assert.doesNotMatch(requestRoute, /currentUser|pool\.|INSERT\s+INTO|hashPassword|dq_learners/);
});

test("the registration page collects student details and distinguishes approval from email verification", () => {
  assert.match(requestPage, /<form/);
  assert.match(requestPage, /fullName/);
  assert.match(requestPage, /email/);
  assert.match(requestPage, /phone/);
  assert.match(requestPage, /password/);
  assert.match(requestPage, /Email verification and company approval are separate/);
});

test("login UI no longer advertises public registration or first-mentor setup", () => {
  assert.match(loginPage, /Account access information/);
  assert.match(loginPage, /Sign in to mentor portal/);
  assert.doesNotMatch(loginPage, /Request a student account|set up first mentor/i);
});

test("only the dedicated public registration route can create a pending student account", () => {
  const apiRoot = new URL("../src/app/api/", import.meta.url);
  const apiSources = sourceFiles(fileURLToPath(apiRoot));
  const accountInsert = /INSERT\s+INTO\s+(?:dataquest\.)?dq_learners\b/i;
  const membershipInsert = /INSERT\s+INTO\s+(?:dataquest\.)?dq_organization_memberships\b/i;
  for (const path of apiSources) {
    const source = readFileSync(path, "utf8");
    if (/api[\\/]auth[\\/]register[\\/]route\.ts$/.test(path)) {
      assert.match(source, accountInsert);
      assert.match(source, /account_status\)\s*VALUES[\s\S]*'pending'/i);
    } else {
      assert.doesNotMatch(source, accountInsert, `${path} must not create learner accounts`);
    }
    if (!/api[\\/]admin[\\/]student-registrations[\\/]route\.ts$/.test(path)) {
      assert.doesNotMatch(source, membershipInsert, `${path} must not create memberships`);
    }
  }
});
