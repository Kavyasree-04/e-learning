import "server-only";
import type { PoolClient } from "pg";
import { cookies } from "next/headers";
import { currentOrganizationContext, hashToken, SESSION_COOKIE } from "@/lib/auth";

export type QuizIdentity = { id: string; role: string };
export type QuizScope =
  | { kind: "legacy"; learnerId: string }
  | { kind: "tenant"; learnerId: string; organizationId: string; membershipId: string };

/** Resolve and lock the caller's session and tenant membership inside the quiz transaction. */
export async function resolveQuizScope(client: PoolClient, user: QuizIdentity, lock: "share" | "update" = "share"): Promise<QuizScope | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await client.query(
    `SELECT s.active_membership_id, l.id, l.role, l.account_status
       FROM dataquest.dq_auth_sessions s
       JOIN dataquest.dq_learners l ON l.id = s.learner_id
      WHERE s.token_hash = $1 AND s.learner_id = $2 AND s.expires_at > now()
      FOR ${lock.toUpperCase()} OF s, l`,
    [hashToken(token), user.id],
  );
  const row = session.rows[0];
  if (!row || row.account_status !== "active") return null;
  if (!row.active_membership_id) return row.role === "student" ? { kind: "legacy", learnerId: user.id } : null;

  const context = await currentOrganizationContext();
  if (!context || context.id !== user.id || context.membershipId !== row.active_membership_id) return null;
  const membership = await client.query(
    `SELECT m.id, m.organization_id, m.role
       FROM dataquest.dq_organization_memberships m
       JOIN dataquest.dq_organizations o ON o.id = m.organization_id
       JOIN dataquest.dq_learners l ON l.id = m.learner_id
      WHERE m.id = $1 AND m.learner_id = $2 AND m.status = 'active'
        AND m.role = 'student' AND o.status = 'approved' AND l.account_status = 'active'
      FOR ${lock.toUpperCase()} OF m, o, l`,
    [row.active_membership_id, user.id],
  );
  const member = membership.rows[0];
  if (!member || context.membershipRole !== "student" || context.organizationId !== member.organization_id) return null;
  return { kind: "tenant", learnerId: user.id, organizationId: member.organization_id, membershipId: member.id };
}

