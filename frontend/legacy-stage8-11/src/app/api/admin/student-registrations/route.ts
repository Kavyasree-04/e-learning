import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { isTrustedOrigin } from "@/lib/csrf";
import { readJsonObject } from "@/lib/request-body";

export const runtime = "nodejs";

const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});

export async function GET() {
  const admin = await requirePlatformAdmin();
  if (!admin) return json({ error: "Not found." }, 404);
  try {
    const result = await pool.query(
      `SELECT r.learner_id AS "registrationId", l.full_name AS "fullName",
              l.email, l.phone, r.status, r.email_verified_at AS "emailVerifiedAt",
              r.submitted_at AS "submittedAt"
       FROM dataquest.dq_student_registration_requests r
       JOIN dataquest.dq_learners l ON l.id = r.learner_id
       WHERE r.status = 'pending' AND l.role = 'student' AND l.account_status = 'pending'
       ORDER BY r.submitted_at ASC, r.learner_id ASC`,
    );
    return json({ registrations: result.rows });
  } catch {
    return json({ error: "Registration requests are temporarily unavailable." }, 503);
  }
}

export async function POST(req: NextRequest) {
  if (!isTrustedOrigin(req.headers.get("origin"))) return json({ error: "Forbidden." }, 403);
  const admin = await requirePlatformAdmin();
  if (!admin) return json({ error: "Not found." }, 404);

  const parsed = await readJsonObject(req, 2 * 1024);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const body = parsed.value;
  if (Object.keys(body).sort().join(",") !== "decision,registrationId" ||
      typeof body.registrationId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.registrationId) ||
      (body.decision !== "approved" && body.decision !== "rejected")) {
    return json({ error: "A valid registration decision is required." }, 400);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    const authority = await client.query(
      `SELECT g.id FROM dataquest.dq_platform_admin_grants g
       JOIN dataquest.dq_learners l ON l.id = g.learner_id
       WHERE g.learner_id = $1 AND g.revoked_at IS NULL AND l.account_status = 'active'
       FOR SHARE OF g, l`,
      [admin.id],
    );
    if (!authority.rowCount) {
      await client.query("ROLLBACK");
      return json({ error: "Not found." }, 404);
    }

    const request = await client.query(
      `SELECT r.learner_id, r.status, l.account_status, l.role
       FROM dataquest.dq_student_registration_requests r
       JOIN dataquest.dq_learners l ON l.id = r.learner_id
       WHERE r.learner_id = $1
       FOR UPDATE OF r, l`,
      [body.registrationId],
    );
    const row = request.rows[0];
    if (!row || row.status !== "pending" || row.account_status !== "pending" || row.role !== "student" ||
        row.learner_id === admin.id) {
      await client.query("ROLLBACK");
      return json({ error: "This registration request is unavailable." }, 404);
    }

    if (body.decision === "approved") {
      // This company LMS expects one approved organization. Never let the
      // reviewer choose an organization from client input.
      const organizations = await client.query(
        `SELECT id FROM dataquest.dq_organizations
         WHERE status = 'approved' ORDER BY id FOR SHARE`,
      );
      if (organizations.rowCount !== 1) {
        await client.query("ROLLBACK");
        return json({ error: "Company membership is not configured for approval." }, 409);
      }
      const organizationId = organizations.rows[0].id;
      await client.query(
        "UPDATE dataquest.dq_learners SET account_status = 'active' WHERE id = $1 AND account_status = 'pending'",
        [row.learner_id],
      );
      const memberships = await client.query(
        `SELECT id, role, status FROM dataquest.dq_organization_memberships
         WHERE organization_id = $1 AND learner_id = $2 FOR UPDATE`,
        [organizationId, row.learner_id],
      );
      if (!memberships.rowCount) {
        await client.query(
          `INSERT INTO dataquest.dq_organization_memberships
             (organization_id, learner_id, role, status, activated_at)
           VALUES ($1,$2,'student','active',now())`,
          [organizationId, row.learner_id],
        );
      } else if (memberships.rows.length !== 1 || memberships.rows[0].role !== "student" || memberships.rows[0].status !== "pending") {
        await client.query("ROLLBACK");
        return json({ error: "This registration request cannot be approved in its current state." }, 409);
      } else {
        await client.query(
          `UPDATE dataquest.dq_organization_memberships
           SET status = 'active', activated_at = now(), revoked_at = NULL
           WHERE id = $1`,
          [memberships.rows[0].id],
        );
      }
    } else {
      await client.query(
        "UPDATE dataquest.dq_learners SET account_status = 'rejected' WHERE id = $1 AND account_status = 'pending'",
        [row.learner_id],
      );
    }

    await client.query(
      `UPDATE dataquest.dq_student_registration_requests
       SET status = $1, reviewed_at = now(), reviewed_by_learner_id = $2
       WHERE learner_id = $3 AND status = 'pending'`,
      [body.decision, admin.id, row.learner_id],
    );
    await client.query("COMMIT");
    return json({ ok: true, decision: body.decision });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return json({ error: "The registration decision could not be saved." }, 503);
  } finally {
    client.release();
  }
}
