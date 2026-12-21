import { NextRequest, NextResponse } from "next/server";
import { currentUser, hashToken, SESSION_COOKIE } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { pool } from "@/lib/db";
import { readJsonObject } from "@/lib/request-body";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return json({ error: "Sign-in required." }, 401);

    const result = await pool.query(
      `SELECT m.id AS "membershipId", o.name AS "organizationName",
              o.slug AS "organizationSlug", m.role
       FROM dataquest.dq_organization_memberships m
       JOIN dataquest.dq_organizations o ON o.id = m.organization_id
       WHERE m.learner_id = $1 AND m.status = 'active' AND o.status = 'approved'
       ORDER BY o.name, o.slug, m.id`,
      [user.id],
    );
    return json({ memberships: result.rows });
  } catch {
    return json({ error: "Could not load organization memberships." }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) return json({ error: "Forbidden." }, 403);

  try {
    const user = await currentUser();
    if (!user) return json({ error: "Sign-in required." }, 401);

    const parsed = await readJsonObject(request, 4 * 1024);
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const body = parsed.value;
    if (Object.keys(body).length !== 1 || Object.keys(body)[0] !== "membershipId" ||
        typeof body.membershipId !== "string" || !UUID.test(body.membershipId)) {
      return json({ error: "A valid membership selector is required." }, 400);
    }

    const token = request.cookies.get(SESSION_COOKIE)?.value;
    if (!token) return json({ error: "Sign-in required." }, 401);
    const tokenHash = hashToken(token);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const session = await client.query(
        `SELECT s.learner_id
         FROM dataquest.dq_auth_sessions s
         JOIN dataquest.dq_learners l ON l.id = s.learner_id
         WHERE s.token_hash = $1 AND s.learner_id = $2
           AND s.expires_at > now() AND l.account_status = 'active'
         FOR UPDATE OF s`,
        [tokenHash, user.id],
      );
      if (!session.rowCount) {
        await client.query("ROLLBACK");
        return json({ error: "Sign-in required." }, 401);
      }

      const membership = await client.query(
        `SELECT m.id AS "membershipId", o.name AS "organizationName",
                o.slug AS "organizationSlug", m.role
         FROM dataquest.dq_organization_memberships m
         JOIN dataquest.dq_organizations o ON o.id = m.organization_id
         WHERE m.id = $1 AND m.learner_id = $2
           AND m.status = 'active' AND o.status = 'approved'
         FOR SHARE OF m, o`,
        [body.membershipId, user.id],
      );
      if (!membership.rowCount) {
        await client.query("ROLLBACK");
        return json({ error: "Membership unavailable." }, 404);
      }

      const updated = await client.query(
        `UPDATE dataquest.dq_auth_sessions
         SET active_membership_id = $1
         WHERE token_hash = $2 AND learner_id = $3 AND expires_at > now()
         RETURNING active_membership_id`,
        [membership.rows[0].membershipId, tokenHash, user.id],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return json({ error: "Sign-in required." }, 401);
      }

      await client.query("COMMIT");
      return json({ activeMembership: membership.rows[0] });
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return json({ error: "Could not switch organization membership." }, 503);
    } finally {
      client.release();
    }
  } catch {
    return json({ error: "Could not switch organization membership." }, 503);
  }
}
