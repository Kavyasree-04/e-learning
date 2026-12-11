import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../src/app/api/messages/route.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../db/migrations/017_tenant_messaging.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

test("messaging derives active organization and role from authenticated server context", () => {
  assert.match(route, /currentOrganizationContext\(\)/);
  assert.match(route, /resolveProjectScope\(client, user, role, lock, context\)/);
  assert.match(route, /context\?\.membershipRole \?\? user\.role/);
  assert.doesNotMatch(route, /body\.(accountId|learnerId|mentorId|organizationId|membershipId|role)/);
});

test("legacy records remain explicitly null-scoped and excluded from tenant reads", () => {
  assert.match(route, /c\.organization_id IS NULL/);
  assert.match(route, /a\.organization_id IS NULL/);
  assert.match(route, /scope\.kind === "tenant"/);
  assert.match(migration, /organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL/);
});

test("tenant conversation and message rows are bound to assignment, organization, and memberships", () => {
  assert.match(migration, /dq_conversation_tenant_assignment_fk[\s\S]*FOREIGN KEY \(assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id\)/);
  assert.match(migration, /dq_message_tenant_conversation_fk[\s\S]*FOREIGN KEY \(conversation_id, organization_id, mentor_membership_id, learner_membership_id\)/);
  assert.match(migration, /dq_message_sender_membership_fk/);
  assert.match(migration, /dq_message_recipient_membership_fk/);
  assert.match(migration, /organization_status IS DISTINCT FROM 'approved'/);
  assert.match(migration, /mentor_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /learner_status IS DISTINCT FROM 'active'/);
});

test("lists, threads, sends, and recipient read markers enforce organization membership scope", () => {
  assert.match(route, /\$\{alias\}\.\$\{membershipSide\}=\$4/);
  assert.match(route, /m\.organization_id IS NOT DISTINCT FROM/);
  assert.match(route, /a\.\$\{ownMembershipColumn\}=\$4/);
  assert.match(route, /m\.recipient_membership_id=\$5/);
  assert.match(route, /m\.recipient_id=\$\$\{scope\.kind === "tenant" \? "3" : "3"\}/);
});

test("sends retain validation, origin-before-body, and retry idempotency", () => {
  const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PATCH"));
  assert.ok(post.indexOf("isTrustedOrigin") < post.indexOf("readJsonObject"));
  assert.match(post, /readJsonObject\(request, 12 \* 1024\)/);
  assert.match(post, /content\.length > 4000/);
  assert.match(post, /ON CONFLICT \(conversation_id,sender_id,client_message_id\) DO NOTHING/);
  assert.match(post, /BEGIN/);
  assert.match(post, /COMMIT/);
  assert.match(post, /body\.clientMessageId/);
});

test("only authenticated recipient membership can set a read marker", () => {
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /m\.recipient_id=\$\$\{scope\.kind === "tenant" \? "3" : "3"\}/);
  assert.match(patch, /m\.recipient_membership_id=\$5/);
  assert.match(patch, /m\.read_at IS NULL/);
  assert.match(patch, /isTrustedOrigin/);
  assert.match(patch, /readJsonObject\(request, 12 \* 1024\)/);
});

test("migration and schema snapshot both include tenant messaging definitions", () => {
  for (const fragment of ["dq_conversation_tenant_assignment_fk", "dq_message_tenant_conversation_fk", "enforce_conversation_assignment_identity", "enforce_message_assignment_participants", "preserve_message_history"]) {
    assert.ok(migration.includes(fragment), `migration missing ${fragment}`);
    assert.ok(schema.includes(fragment), `schema missing ${fragment}`);
  }
  assert.match(migration, /BEGIN;[\s\S]*LOCK TABLE dataquest\.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;[\s\S]*COMMIT;/);
});
