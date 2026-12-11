import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeOrganizationName,
  normalizeOrganizationSlug,
  validateOrganizationRegistration,
} from "../src/lib/organization-registration.ts";

const route = readFileSync(new URL("../src/app/api/organizations/registrations/route.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../db/migrations/010_organization_registration.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("organization names and slugs are normalized and bounded", () => {
  assert.equal(normalizeOrganizationName("  Acme   Analytics  "), "Acme Analytics");
  assert.equal(normalizeOrganizationName("A"), null);
  assert.equal(normalizeOrganizationName(`Bad\nName`), null);
  assert.equal(normalizeOrganizationSlug("  ACME   NORTH  "), "acme-north");
  assert.equal(normalizeOrganizationSlug("acme--north"), "acme-north");
  assert.equal(normalizeOrganizationSlug("Acme_Inc"), null);
  assert.equal(normalizeOrganizationSlug("école"), null);
  assert.deepEqual(validateOrganizationRegistration({ name: "Acme", slug: "ACME" }), { name: "Acme", slug: "acme" });
});

test("registration requires an authenticated session and takes registrant identity only from currentUser", () => {
  assert.match(route, /const user = await currentUser\(\)/);
  assert.match(route, /if \(!user\).*status: 401/s);
  assert.match(route, /registrant_learner_id\)[\s\S]*\[registration\.name, registration\.slug, user\.id\]/);
  assert.doesNotMatch(route, /body\.(organizationId|registrantId|learnerId|userId|status|role)/);
});

test("writes require trusted Origin, bounded JSON, and strict fields before database access", () => {
  assert.ok(route.indexOf("isTrustedOrigin") < route.indexOf("readJsonObject"));
  assert.match(route, /readJsonObject\(request, 4 \* 1024\)/);
  assert.match(route, /Only name and slug are accepted/);
  assert.ok(route.indexOf("readJsonObject") < route.indexOf("pool.connect"));
});

test("registration is always pending, transactional, and duplicate slugs receive a safe conflict", () => {
  assert.match(route, /VALUES \(\$1, \$2, 'pending', \$3\)/);
  assert.match(route, /await client\.query\("BEGIN"\)/);
  assert.match(route, /await client\.query\("COMMIT"\)/);
  assert.match(route, /await client\.query\("ROLLBACK"\)/);
  assert.match(route, /code === "23505"/);
  assert.match(route, /status: 409/);
  assert.doesNotMatch(route, /INSERT INTO dataquest\.dq_organization_memberships|owner|approve/i);
  assert.doesNotMatch(route, /UPDATE dataquest\.dq_organizations/);
});

test("registrant attribution is additive and legacy organizations remain unmapped", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS registrant_learner_id UUID\s+REFERENCES dataquest\.dq_learners\(id\) ON DELETE RESTRICT/);
  assert.doesNotMatch(migration, /UPDATE dataquest\.dq_organizations|SET registrant_learner_id|ADD COLUMN IF NOT EXISTS registrant_learner_id UUID NOT NULL/);
  const marker = "-- Stage 10D organization registration attribution (migration 010).";
  const markerIndex = schema.lastIndexOf(marker);
  assert.notEqual(markerIndex, -1);
  const nextMarker = schema.indexOf("-- Stage 10H active membership session foundation (migration 011).", markerIndex);
  const schemaSection = schema.slice(markerIndex + marker.length, nextMarker < 0 ? undefined : nextMarker);
  assert.equal(schemaSection.replace(/\r\n/g, "\n").trim(), migration.replace(/\r\n/g, "\n").trim());
});

test("no self-approval or approval interface is introduced", () => {
  assert.match(route, /export async function GET\(\)[\s\S]*WHERE registrant_learner_id = \$1/);
  assert.doesNotMatch(route, /approved_at|status\s*=\s*'approved'|approval_reference/);
});
