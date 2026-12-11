import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../src/app/api/organizations/registrations/route.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/organization/register/page.tsx", import.meta.url), "utf8");

test("registration status requires authentication and scopes solely to the session registrant", () => {
  const getRoute = route.slice(route.indexOf("export async function GET"));
  assert.match(getRoute, /const user = await currentUser\(\)/);
  assert.match(getRoute, /if \(!user\).*status: 401/s);
  assert.match(getRoute, /WHERE registrant_learner_id = \$1/);
  assert.match(getRoute, /\[user\.id\]/);
  assert.doesNotMatch(getRoute, /request|params|searchParams|registrantId|learnerId/i);
});

test("response query returns only safe registration status fields", () => {
  const getRoute = route.slice(route.indexOf("export async function GET"));
  assert.match(getRoute, /SELECT name, slug, status, created_at AS submitted_at/);
  assert.doesNotMatch(getRoute, /approval_reference|approved_at|challenge_hash|challenge_expires_at|organization_id|registrant_learner_id,|SELECT \*/i);
});

test("status endpoint returns safe errors without database details", () => {
  const getRoute = route.slice(route.indexOf("export async function GET"));
  assert.match(getRoute, /catch\s*\{[\s\S]*error: "Could not load organization registrations\."[\s\S]*status: 503/);
  assert.match(getRoute, /Cache-Control": "private, no-store"/);
  assert.doesNotMatch(getRoute, /console\.|error\.message|error\.stack/);
});

test("registration page handles loading, empty, error, pending, approved, and suspended states", () => {
  assert.match(page, /loadingRegistrations/);
  assert.match(page, /No organization requests yet\./);
  assert.match(page, /registrationError/);
  assert.match(page, /registration\.status === "pending"/);
  assert.match(page, /registration\.status === "approved"/);
  assert.match(page, /"Suspended"/);
  assert.match(page, /loadRegistrations\(\)/);
});
