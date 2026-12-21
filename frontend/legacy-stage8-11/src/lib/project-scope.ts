import "server-only";
import type { PoolClient } from "pg";
import { cookies } from "next/headers";
import { hashToken, SESSION_COOKIE, type OrganizationContext } from "@/lib/auth";

export type ProjectRole = "student" | "mentor";
export type ProjectUser = { id: string; role: string };
export type ProjectScope =
  | { kind: "legacy"; accountId: string; role: ProjectRole }
  | { kind: "tenant"; accountId: string; organizationId: string; membershipId: string; role: ProjectRole };

/** Resolve project ownership from the session and lock membership state for the transaction. */
export async function resolveProjectScope(
  client: PoolClient,
  user: ProjectUser,
  requiredRole: ProjectRole,
  lock: "share" | "update" = "share",
  context: OrganizationContext | null = null,
): Promise<ProjectScope | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const sessionResult = await client.query(
    `SELECT s.active_membership_id, l.id, l.role, l.account_status
       FROM dataquest.dq_auth_sessions s
       JOIN dataquest.dq_learners l ON l.id=s.learner_id
      WHERE s.token_hash=$1 AND s.learner_id=$2 AND s.expires_at>now()
      FOR ${lock.toUpperCase()} OF s, l`,
    [hashToken(token), user.id],
  );
  const session = sessionResult.rows[0];
  if (!session || session.account_status !== "active") return null;
  if (!session.active_membership_id) {
    if (context) return null;
    return session.role === requiredRole ? { kind: "legacy", accountId: user.id, role: requiredRole } : null;
  }

  if (!context || context.id !== user.id || context.membershipId !== session.active_membership_id) return null;
  const memberResult = await client.query(
    `SELECT m.id, m.organization_id, m.role
       FROM dataquest.dq_organization_memberships m
       JOIN dataquest.dq_organizations o ON o.id=m.organization_id
       JOIN dataquest.dq_learners l ON l.id=m.learner_id
      WHERE m.id=$1 AND m.learner_id=$2 AND m.status='active'
        AND m.role=$3 AND o.status='approved' AND l.account_status='active'
      FOR ${lock.toUpperCase()} OF m, o, l`,
    [session.active_membership_id, user.id, requiredRole],
  );
  const membership = memberResult.rows[0];
  if (!membership || context.membershipRole !== requiredRole || context.organizationId !== membership.organization_id) return null;
  return { kind: "tenant", accountId: user.id, organizationId: membership.organization_id, membershipId: membership.id, role: requiredRole };
}
