import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { hashToken, SESSION_COOKIE } from "@/lib/auth";
import { pool } from "@/lib/db";
import type { PoolClient } from "pg";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});

function safeErrorCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) return "UNKNOWN";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(code) ? code : "UNKNOWN";
}

export async function GET() {
  let client: PoolClient | null = null;
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return json({ user: null, activeMembership: null, memberships: [], platformAdmin: false });

    client = await pool.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tokenHash = hashToken(token);
    const session = await client.query(
      `SELECT l.id
       FROM dataquest.dq_auth_sessions s
       JOIN dataquest.dq_learners l ON l.id=s.learner_id
       WHERE s.token_hash=$1 AND s.expires_at>now() AND l.account_status='active'`,
      [tokenHash],
    );
    if (!session.rowCount) {
      await client.query("COMMIT");
      return json({ user: null, activeMembership: null, memberships: [], platformAdmin: false });
    }

    const result = await client.query(
      "SELECT l.id,l.email,l.full_name,l.role AS account_role,s.active_membership_id AS selected_membership_id,selected.id AS valid_membership_id,selected.role AS membership_role,selected_org.id AS valid_organization_id,selected_org.name AS selected_organization_name,selected_org.slug AS selected_organization_slug,COALESCE(available.items,'[]'::json) AS available_memberships,EXISTS (SELECT 1 FROM dataquest.dq_platform_admin_grants g WHERE g.learner_id=l.id AND g.revoked_at IS NULL) AS platform_admin FROM dataquest.dq_auth_sessions s JOIN dataquest.dq_learners l ON l.id=s.learner_id LEFT JOIN dataquest.dq_organization_memberships selected ON selected.id=s.active_membership_id AND selected.learner_id=s.learner_id AND selected.status='active' LEFT JOIN dataquest.dq_organizations selected_org ON selected_org.id=selected.organization_id AND selected_org.status='approved' LEFT JOIN LATERAL (SELECT json_agg(json_build_object('membershipId',m.id,'organizationName',o.name,'organizationSlug',o.slug,'role',m.role) ORDER BY o.name,o.slug,m.id) AS items FROM dataquest.dq_organization_memberships m JOIN dataquest.dq_organizations o ON o.id=m.organization_id WHERE m.learner_id=l.id AND m.status='active' AND o.status='approved') available ON true WHERE s.token_hash=$1 AND s.expires_at>now() AND l.account_status='active'",
      [tokenHash],
    );
    const row = result.rows[0];
    await client.query("COMMIT");
    if (!row) return json({ user: null, activeMembership: null, memberships: [], platformAdmin: false });

    const activeMembership = row.valid_membership_id && row.valid_organization_id
      ? {
        membershipId: row.valid_membership_id,
        organizationName: row.selected_organization_name,
        organizationSlug: row.selected_organization_slug,
        role: row.membership_role,
      }
      : null;
    const memberships = row.available_memberships as {
      membershipId: string;
      organizationName: string;
      organizationSlug: string;
      role: "student" | "mentor";
    }[];
    const membershipInvalid = Boolean(row.selected_membership_id) && !activeMembership;

    return json({
      user: {
        email: row.email,
        name: row.full_name,
        role: activeMembership?.role ?? row.account_role,
      },
      activeMembership,
      memberships,
      // UI capability only; protected APIs must call requirePlatformAdmin().
      platformAdmin: Boolean(row.platform_admin),
      membershipSelectionRequired: !activeMembership && (membershipInvalid || memberships.length > 0),
      membershipInvalid,
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (process.env.NODE_ENV === "development") {
      console.error("Session verification failed", { code: safeErrorCode(error) });
    }
    return json({ user: null, activeMembership: null, memberships: [], platformAdmin: false, error: "Session unavailable." }, 503);
  } finally {
    client?.release();
  }
}
