import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../src/app/api/messages/route.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../db/migrations/007_messaging.sql", import.meta.url), "utf8");
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const ui = readFileSync(new URL("../src/components/MessagesPanel.tsx", import.meta.url), "utf8");
const mentorDashboard = readFileSync(new URL("../src/app/mentor/page.tsx", import.meta.url), "utf8");

test("conversation and thread reads are scoped to the authenticated participant assignment", () => {
  assert.match(route, /currentUser\(\)/);
  assert.match(route, /currentOrganizationContext\(\)/);
  assert.match(route, /resolveProjectScope\(client, user, role, lock, context\)/);
  assert.match(route, /a\.\$\{account\}=\$1/);
  assert.match(route, /WHERE c\.id=\$\$\{scope\.kind === "tenant" \? "5" : "3"\} AND/);
  assert.match(route, /Conversation unavailable\./);
});

test("mentor conversation access is assignment-scoped and inactive learners are excluded", () => {
  assert.match(route, /a\.\$\{accountSide\}=\$1/);
  assert.match(route, /learner\.account_status='active'/);
  assert.match(route, /JOIN dataquest\.dq_mentor_learner_assignments a ON a\.id=c\.assignment_id/);
  assert.match(route, /WHERE c\.id=\$\$\{scope\.kind === "tenant" \? "5" : "3"\} AND/);
});

test("message sender and recipient are derived from session and assignment, never request identity fields", () => {
  assert.match(route, /const senderId = scope\.accountId/);
  assert.match(route, /const recipientId = student \? row\.mentor_id : row\.learner_id/);
  assert.match(route, /clientMessageId,content,conversationId/);
  assert.doesNotMatch(route, /body\.(senderId|recipientId|learnerId|mentorId|role)/);
});

test("only the assigned message recipient can mark received messages read", () => {
  assert.match(route, /m\.recipient_id=\$\$\{scope\.kind === "tenant" \? "3" : "3"\}/);
  assert.match(route, /m\.read_at IS NULL/);
  assert.match(route, /UPDATE dataquest\.dq_messages m SET read_at=now\(\)/);
});

test("message content, request size, CSRF, and unexpected fields are checked", () => {
  assert.match(route, /isTrustedOrigin\(request\.headers\.get\("origin"\)\)/);
  assert.match(route, /readJsonObject\(request, 12 \* 1024\)/);
  assert.match(route, /content\.length > 4000/);
  assert.match(route, /Unexpected|Invalid message|Invalid read request/);
});

test("CSRF validation precedes body parsing, and concurrent retries are idempotent", () => {
  const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PATCH"));
  assert.ok(post.indexOf("isTrustedOrigin") < post.indexOf("readJsonObject"));
  assert.match(post, /ON CONFLICT \(conversation_id,sender_id,client_message_id\) DO NOTHING/);
  assert.match(post, /await client\.query\("BEGIN"\)/);
  assert.match(post, /await client\.query\("COMMIT"\)/);
});

test("read updates cannot change a message unless the signed-in participant is its recipient", () => {
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /m\.recipient_id=\$\$\{scope\.kind === "tenant" \? "3" : "3"\}/);
  assert.match(patch, /m\.conversation_id=c\.id/);
  assert.match(patch, /m\.id=ANY\(\$2::uuid\[\]\)/);
});

test("inactive participants retain history while sends require active assignment members", () => {
  assert.match(route, /mentor_status !== "active" \|\| row\.learner_status !== "active"/);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON dataquest\.dq_messages/);
});

test("database provides one assignment conversation, idempotent messages, and retained history", () => {
  for (const source of [migration, schema]) {
    assert.match(source, /UNIQUE \(assignment_id\)|assignment_id UUID NOT NULL UNIQUE/);
    assert.match(source, /dq_message_idempotency_unique UNIQUE \(conversation_id,sender_id,client_message_id\)/);
    assert.match(source, /ON DELETE RESTRICT/);
    assert.match(source, /CREATE TRIGGER dq_message_history_guard\s+BEFORE UPDATE OR DELETE/);
    assert.match(source, /enforce_message_assignment_participants/);
  }
});

test("migration PL/pgSQL functions match schema definitions and participant function has one declaration section", () => {
  const functionBody = (source, name) => {
    const escapedName = name.replaceAll(".", "\\.");
    const match = source.match(new RegExp(`CREATE OR REPLACE FUNCTION ${escapedName}[\\s\\S]*?\\$\\$;`));
    assert.ok(match, `missing function ${name}`);
    return match[0].replace(/\s+/g, " ").replace(/\s*([(),;])\s*/g, "$1").trim();
  };
  for (const name of [
    "dataquest.create_assignment_conversation",
    "dataquest.enforce_message_assignment_participants",
    "dataquest.preserve_message_history",
  ]) assert.equal(functionBody(migration, name), functionBody(schema, name), `${name} differs between migration and schema`);

  const participantFunction = functionBody(migration, "dataquest.enforce_message_assignment_participants");
  assert.equal((participantFunction.match(/\bDECLARE\b/g) ?? []).length, 1);
  assert.match(migration, /DECLARE\s+assignment_mentor UUID;\s+assignment_learner UUID;\s+actual_mentor_role TEXT;\s+actual_learner_role TEXT;/);
});

test("backfill transaction locks assignments before selecting and installs trigger before commit", () => {
  for (const source of [migration, schema]) {
    const conversationTable = source.indexOf("CREATE TABLE IF NOT EXISTS dataquest.dq_conversations");
    const messagingStart = source.lastIndexOf("BEGIN;", conversationTable);
    const messaging = source.slice(messagingStart);
    assert.ok(messaging.indexOf("BEGIN;") < messaging.indexOf("LOCK TABLE dataquest.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;"));
    assert.ok(messaging.indexOf("LOCK TABLE dataquest.dq_mentor_learner_assignments") < messaging.indexOf("INSERT INTO dataquest.dq_conversations"));
    assert.ok(messaging.indexOf("CREATE TRIGGER dq_assignment_create_conversation") < messaging.indexOf("COMMIT;"));
  }
});

test("mentor dashboard uses MessagesPanel without the outdated static placeholder", () => {
  assert.match(mentorDashboard, /MessagesPanel role="mentor"/);
  assert.match(mentorDashboard, /href="\/mentor#messages"/);
  assert.doesNotMatch(mentorDashboard, /<b>Student messages<\/b>/);
  assert.doesNotMatch(mentorDashboard, /Mentor assignments are provisioned by the platform/);
});

test("selected conversation displays a dedicated loading state before empty/select copy", () => {
  assert.match(ui, /const \[threadLoading, setThreadLoading\] = useState\(false\)/);
  assert.match(ui, /setThreadLoading\(true\)/);
  assert.match(ui, /Loading conversation messages/);
  assert.match(ui, /threadLoading \? <div[^>]+role="status"/);
  assert.match(ui, /threadLoading \? <div[\s\S]*?thread \?/);
});

test("messaging UI provides conversation history, unread state, and safe send states", () => {
  assert.match(ui, /unreadCount/);
  assert.match(ui, /messages-history/);
  assert.match(ui, /Sending…/);
  assert.match(ui, /No conversations are available yet/);
  assert.match(ui, /crypto\.randomUUID\(\)/);
});
