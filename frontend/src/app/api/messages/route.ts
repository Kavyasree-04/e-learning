import { NextRequest, NextResponse } from "next/server";
import { currentOrganizationContext, currentUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { pool } from "@/lib/db";
import { readJsonObject } from "@/lib/request-body";
import { resolveProjectScope, type ProjectScope, type ProjectRole } from "@/lib/project-scope";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
const ok = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
type ChatUser = { id: string; role: string };

async function sessionScope(user: ChatUser, role: ProjectRole, context: Awaited<ReturnType<typeof currentOrganizationContext>>, client: import("pg").PoolClient, lock: "share" | "update" = "share") {
  return resolveProjectScope(client, user, role, lock, context);
}

function ownership(scope: ProjectScope, account: string, alias = "c") {
  if (scope.kind === "legacy") {
    return { sql: `(${alias}.organization_id IS NULL AND ${alias}.mentor_membership_id IS NULL AND ${alias}.learner_membership_id IS NULL AND ${alias}.mentor_id IS NULL AND ${alias}.learner_id IS NULL AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL AND a.${account}=$1 AND me.role=$2)`, values: [scope.accountId, scope.role] };
  }
  const membershipSide = scope.role === "student" ? "learner_membership_id" : "mentor_membership_id";
  const accountSide = scope.role === "student" ? "learner_id" : "mentor_id";
  return { sql: `(${alias}.organization_id=$3 AND ${alias}.${membershipSide}=$4 AND ${alias}.${accountSide}=$1 AND a.organization_id=$3 AND a.${membershipSide}=$4 AND a.${accountSide}=$1 AND a.mentor_membership_id IS NOT NULL AND a.learner_membership_id IS NOT NULL AND o.status='approved' AND mm.status='active' AND mm.role='mentor' AND lm.status='active' AND lm.role='student' AND mentor.account_status='active' AND learner.account_status='active')`, values: [scope.accountId, scope.role, scope.organizationId, scope.membershipId] };
}

function scopeJoins(scope: ProjectScope) {
  return scope.kind === "tenant"
    ? `JOIN dataquest.dq_organizations o ON o.id=a.organization_id
       JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
       JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
       JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id
       JOIN dataquest.dq_learners learner ON learner.id=a.learner_id`
    : `JOIN dataquest.dq_learners me ON me.id=$1 JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id JOIN dataquest.dq_learners learner ON learner.id=a.learner_id`;
}

export async function GET(request: NextRequest) {
  let client: import("pg").PoolClient | undefined;
  try {
    const user = await currentUser() as ChatUser | null;
    if (!user) return fail("Sign-in required.", 401);
    const context = await currentOrganizationContext();
    const role = (context?.membershipRole ?? user.role) as ProjectRole;
    if (role !== "student" && role !== "mentor") return fail("Sign-in required.", 401);
    const params = request.nextUrl.searchParams;
    for (const key of new Set(params.keys())) if (!["conversationId", "limit", "before"].includes(key) || params.getAll(key).length !== 1) return fail("Invalid request.", 400);
    const conversationId = params.get("conversationId");
    const limitText = params.get("limit");
    const before = params.get("before");
    if (conversationId && !UUID.test(conversationId)) return fail("Conversation unavailable.", 404);
    const limit = limitText === null ? 50 : Number(limitText);
    const cursor = before?.split("|");
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (before !== null && (!cursor || cursor.length !== 2 || !Number.isFinite(Date.parse(cursor[0])) || !UUID.test(cursor[1])))) return fail("Invalid request.", 400);
    if (!conversationId && (before !== null || limitText !== null)) return fail("Invalid request.", 400);

    client = await pool.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const scope = await sessionScope(user, role, context, client);
    if (!scope) { await client.query("ROLLBACK"); return fail("Sign-in required.", 401); }
    const filter = ownership(scope, role === "student" ? "learner_id" : "mentor_id");
    const joins = scopeJoins(scope);
    if (!conversationId) {
      const result = await client.query(
        `SELECT c.id AS "conversationId", c.last_message_at AS "lastMessageAt",
                CASE WHEN $2='student' THEN mentor.full_name ELSE learner.full_name END AS "participantName",
                lm.content AS "lastMessage", COALESCE(unread.count,0)::int AS "unreadCount"
         FROM dataquest.dq_conversations c JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id ${joins}
         LEFT JOIN LATERAL (SELECT content FROM dataquest.dq_messages m WHERE m.conversation_id=c.id
           AND m.organization_id IS NOT DISTINCT FROM c.organization_id
           AND m.mentor_membership_id IS NOT DISTINCT FROM c.mentor_membership_id
           AND m.learner_membership_id IS NOT DISTINCT FROM c.learner_membership_id
           ORDER BY created_at DESC,id DESC LIMIT 1) lm ON true
         LEFT JOIN LATERAL (SELECT COUNT(*) AS count FROM dataquest.dq_messages m WHERE m.conversation_id=c.id
           AND m.recipient_id=$1 AND m.organization_id IS NOT DISTINCT FROM c.organization_id
           AND m.mentor_membership_id IS NOT DISTINCT FROM c.mentor_membership_id
           AND m.learner_membership_id IS NOT DISTINCT FROM c.learner_membership_id AND m.read_at IS NULL) unread ON true
         WHERE ${filter.sql} AND ($2='student' OR learner.account_status='active')
         ORDER BY c.last_message_at DESC NULLS LAST,c.created_at DESC`,
        scope.kind === "tenant"
          ? [scope.accountId, role, scope.organizationId, scope.membershipId]
          : [scope.accountId, role]);
      await client.query("COMMIT");
      return ok({ conversations: result.rows });
    }
    const access = await client.query(
      `SELECT c.id AS "conversationId",c.organization_id,c.mentor_membership_id,c.learner_membership_id,
              CASE WHEN $2='student' THEN mentor.full_name ELSE learner.full_name END AS "participantName"
       FROM dataquest.dq_conversations c JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id ${joins}
       WHERE c.id=$${scope.kind === "tenant" ? "5" : "3"} AND ${filter.sql}`,
      scope.kind === "tenant" ? [scope.accountId, role, scope.organizationId, scope.membershipId, conversationId] : [scope.accountId, role, conversationId]);
    if (!access.rowCount) { await client.query("ROLLBACK"); return fail("Conversation unavailable.", 404); }
    const messages = await client.query(
      `SELECT id,sender_role AS "senderRole",content,created_at AS "createdAt",read_at AS "readAt"
       FROM dataquest.dq_messages WHERE conversation_id=$1
         AND organization_id IS NOT DISTINCT FROM $4::uuid
         AND mentor_membership_id IS NOT DISTINCT FROM $5::uuid AND learner_membership_id IS NOT DISTINCT FROM $6::uuid
         AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid))
       ORDER BY created_at DESC,id DESC LIMIT $7`,
      [conversationId, cursor?.[0] ?? null, cursor?.[1] ?? null, access.rows[0].organization_id,
        access.rows[0].mentor_membership_id, access.rows[0].learner_membership_id, limit + 1]);
    const hasMore = messages.rows.length > limit;
    const page = messages.rows.slice(0, limit).reverse();
    await client.query("COMMIT");
    return ok({ conversation: { conversationId: access.rows[0].conversationId, participantName: access.rows[0].participantName }, messages: page, hasMore, nextBefore: hasMore && page.length ? `${page[0].createdAt}|${page[0].id}` : null });
  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return fail("Messages are temporarily unavailable.", 503);
  } finally { client?.release(); }
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return fail("Forbidden.", 403);
  let client: import("pg").PoolClient | undefined;
  try {
    const user = await currentUser() as ChatUser | null;
    if (!user) return fail("Sign-in required.", 401);
    const context = await currentOrganizationContext();
    const role = (context?.membershipRole ?? user.role) as ProjectRole;
    if (role !== "student" && role !== "mentor") return fail("Sign-in required.", 401);
    const parsed = await readJsonObject(request, 12 * 1024);
    if (!parsed.ok) return fail(parsed.error, parsed.status);
    const body = parsed.value;
    if (Object.keys(body).sort().join(",") !== "clientMessageId,content,conversationId" || typeof body.conversationId !== "string" || !UUID.test(body.conversationId) || typeof body.clientMessageId !== "string" || !UUID.test(body.clientMessageId) || typeof body.content !== "string") return fail("Invalid message.", 400);
    const content = body.content.trim();
    if (!content || content.length > 4000) return fail("Messages must be between 1 and 4,000 characters.", 400);
    client = await pool.connect();
    await client.query("BEGIN");
    const scope = await sessionScope(user, role, context, client, "share");
    if (!scope) { await client.query("ROLLBACK"); return fail("Sign-in required.", 401); }
    const values = scope.kind === "tenant" ? [body.conversationId, scope.accountId, scope.organizationId, scope.membershipId]
      : [body.conversationId, scope.accountId, null];
    const ownAccountColumn = role === "student" ? "learner_id" : "mentor_id";
    const ownMembershipColumn = role === "student" ? "learner_membership_id" : "mentor_membership_id";
    const tenantWhere = scope.kind === "tenant"
      ? `c.organization_id=$3 AND a.organization_id=$3 AND a.${ownAccountColumn}=$2 AND a.${ownMembershipColumn}=$4 AND c.${ownMembershipColumn}=$4 AND o.status='approved' AND mm.status='active' AND mm.role='mentor' AND lm.status='active' AND lm.role='student'`
      : `c.organization_id IS NULL AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL AND $3::uuid IS NULL AND ((a.mentor_id=$2 AND mentor.role='mentor') OR (a.learner_id=$2 AND learner.role='student'))`;
    const conversation = await client.query(
      `SELECT c.id,a.mentor_id,a.learner_id,c.organization_id,c.mentor_membership_id,c.learner_membership_id,
              mentor.account_status AS mentor_status,learner.account_status AS learner_status,
              a.mentor_membership_id AS tenant_mentor_id,a.learner_membership_id AS tenant_learner_id
       FROM dataquest.dq_conversations c JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id
       JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id JOIN dataquest.dq_learners learner ON learner.id=a.learner_id
       ${scope.kind === "tenant" ? `JOIN dataquest.dq_organizations o ON o.id=a.organization_id
         JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
         JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id` : ""}
       WHERE c.id=$1 AND ${tenantWhere} AND (a.mentor_id=$2 OR a.learner_id=$2)
       FOR SHARE OF c,a,mentor,learner ${scope.kind === "tenant" ? ",o,mm,lm" : ""}`,
      values);
    if (!conversation.rowCount) { await client.query("ROLLBACK"); return fail("Conversation unavailable.", 404); }
    const row = conversation.rows[0];
    if (row.mentor_status !== "active" || row.learner_status !== "active") { await client.query("ROLLBACK"); return fail("Conversation unavailable.", 404); }
    const student = role === "student";
    const senderId = scope.accountId;
    const recipientId = student ? row.mentor_id : row.learner_id;
    const senderMembership = scope.kind === "tenant" ? scope.membershipId : null;
    const recipientMembership = scope.kind === "tenant" ? (student ? row.tenant_mentor_id : row.tenant_learner_id) : null;
    const inserted = await client.query(
      `INSERT INTO dataquest.dq_messages(conversation_id,sender_id,recipient_id,sender_role,client_message_id,content,organization_id,mentor_membership_id,learner_membership_id,sender_membership_id,recipient_membership_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (conversation_id,sender_id,client_message_id) DO NOTHING
       RETURNING id,sender_role AS "senderRole",content,created_at AS "createdAt",read_at AS "readAt"`,
      [row.id,senderId,recipientId,role,body.clientMessageId,content,row.organization_id,row.tenant_mentor_id ? row.organization_id : null,row.tenant_learner_id ? row.tenant_learner_id : null,senderMembership,recipientMembership]);
    let message = inserted.rows[0];
    if (!message) {
      const duplicate = await client.query(
        `SELECT id,sender_role AS "senderRole",content,created_at AS "createdAt",read_at AS "readAt" FROM dataquest.dq_messages
         WHERE conversation_id=$1 AND sender_id=$2 AND client_message_id=$3
           AND organization_id IS NOT DISTINCT FROM $4::uuid
           AND sender_membership_id IS NOT DISTINCT FROM $5::uuid`,
        [row.id,senderId,body.clientMessageId,row.organization_id,senderMembership]);
      if (!duplicate.rowCount || duplicate.rows[0].content !== content) { await client.query("ROLLBACK"); return fail("Message request was already used.", 409); }
      message = duplicate.rows[0];
    } else {
      await client.query(`UPDATE dataquest.dq_conversations SET last_message_at=GREATEST(COALESCE(last_message_at,$2),$2)
        WHERE id=$1 AND organization_id IS NOT DISTINCT FROM $3::uuid`, [row.id,message.createdAt,row.organization_id]);
    }
    await client.query("COMMIT");
    return ok({ message }, inserted.rowCount ? 201 : 200);
  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return fail("Message could not be sent.", 503);
  } finally { client?.release(); }
}

export async function PATCH(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return fail("Forbidden.", 403);
  let client: import("pg").PoolClient | undefined;
  try {
    const user = await currentUser() as ChatUser | null;
    if (!user) return fail("Sign-in required.", 401);
    const context = await currentOrganizationContext();
    const role = (context?.membershipRole ?? user.role) as ProjectRole;
    if (role !== "student" && role !== "mentor") return fail("Sign-in required.", 401);
    const parsed = await readJsonObject(request, 12 * 1024);
    if (!parsed.ok) return fail(parsed.error, parsed.status);
    const body = parsed.value;
    if (Object.keys(body).sort().join(",") !== "conversationId,messageIds" || typeof body.conversationId !== "string" || !UUID.test(body.conversationId) || !Array.isArray(body.messageIds) || body.messageIds.length < 1 || body.messageIds.length > 100 || !body.messageIds.every((id) => typeof id === "string" && UUID.test(id)) || new Set(body.messageIds).size !== body.messageIds.length) return fail("Invalid read request.", 400);
    client = await pool.connect();
    await client.query("BEGIN");
    const scope = await sessionScope(user, role, context, client, "share");
    if (!scope) { await client.query("ROLLBACK"); return fail("Sign-in required.", 401); }
    const accountColumn = role === "student" ? "learner_id" : "mentor_id";
    const membershipColumn = role === "student" ? "learner_membership_id" : "mentor_membership_id";
    const tenantPred = scope.kind === "tenant"
      ? `c.organization_id=$4 AND c.${membershipColumn}=$5 AND a.organization_id=$4 AND a.${membershipColumn}=$5 AND m.organization_id=$4 AND m.${membershipColumn}=$5 AND m.recipient_membership_id=$5 AND o.status='approved' AND mm.organization_id=$4 AND mm.role='mentor' AND mm.status='active' AND lm.organization_id=$4 AND lm.role='student' AND lm.status='active'`
      : `c.organization_id IS NULL AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL AND m.organization_id IS NULL AND m.${membershipColumn} IS NULL AND m.recipient_membership_id IS NULL AND me.role=$4`;
    const params = scope.kind === "tenant" ? [body.conversationId,body.messageIds,scope.accountId,scope.organizationId,scope.membershipId] : [body.conversationId,body.messageIds,scope.accountId,role];
    const participantJoins = scope.kind === "tenant"
      ? `JOIN dataquest.dq_organizations o ON o.id=a.organization_id
         JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
         JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
         JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id AND mentor.account_status='active'
         JOIN dataquest.dq_learners learner ON learner.id=a.learner_id AND learner.account_status='active'`
      : `JOIN dataquest.dq_learners me ON me.id=$2`;
    const accessCondition = scope.kind === "tenant"
      ? `c.organization_id=$2 AND c.${membershipColumn}=$4 AND a.organization_id=$2 AND a.${membershipColumn}=$4 AND a.${accountColumn}=$3
         AND o.status='approved' AND mm.status='active' AND mm.role='mentor' AND lm.status='active' AND lm.role='student'`
      : `c.organization_id IS NULL AND c.mentor_membership_id IS NULL AND c.learner_membership_id IS NULL
         AND a.organization_id IS NULL AND a.mentor_membership_id IS NULL AND a.learner_membership_id IS NULL
         AND a.${accountColumn}=$2 AND me.role=$3`;
    const accessParams = scope.kind === "tenant"
      ? [body.conversationId,scope.organizationId,scope.accountId,scope.membershipId]
      : [body.conversationId,scope.accountId,role];
    const allowed = await client.query(
      `SELECT c.id FROM dataquest.dq_conversations c
       JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id ${participantJoins}
       WHERE c.id=$1 AND ${accessCondition}
       FOR SHARE OF c,a${scope.kind === "tenant" ? ",o,mm,lm,mentor,learner" : ",me"}`,
      accessParams);
    if (!allowed.rowCount) { await client.query("COMMIT"); return ok({ read: [] }); }
    const result = await client.query(
      `UPDATE dataquest.dq_messages m SET read_at=now()
       FROM dataquest.dq_conversations c JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id
       ${scope.kind === "tenant" ? `JOIN dataquest.dq_organizations o ON o.id=a.organization_id
         JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
         JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id` : `JOIN dataquest.dq_learners me ON me.id=$3`}
       WHERE m.conversation_id=c.id AND c.id=$1 AND m.id=ANY($2::uuid[]) AND m.recipient_id=$${scope.kind === "tenant" ? "3" : "3"}
         AND a.${accountColumn}=$3 AND ${tenantPred} AND m.read_at IS NULL
       RETURNING m.id,m.read_at AS "readAt"`, params);
    await client.query("COMMIT");
    return ok({ read: result.rows });
  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return fail("Messages are temporarily unavailable.", 503);
  } finally { client?.release(); }
}
