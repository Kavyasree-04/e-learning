import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { readJsonObject } from "@/lib/request-body";
import { isTrustedOrigin } from "@/lib/csrf";
import { checkRateLimits } from "@/lib/rate-limit";
import { validateStudentRegistration } from "@/lib/student-registration";

export const runtime = "nodejs";

const response = (status: number, body: Record<string, unknown>) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});

export async function POST(req: NextRequest) {
  if (!isTrustedOrigin(req.headers.get("origin"))) return response(403, { error: "Forbidden." });

  const ipLimit = await checkRateLimits(req, [{ name: "student-register-ip", requests: 5, window: "1 h" }]);
  if (ipLimit.status === "unavailable") return response(503, { error: "Registration is temporarily unavailable." });
  if (ipLimit.status === "rate_limited") return response(429, { error: "Too many registration attempts. Try again later." });

  const parsed = await readJsonObject(req, 8 * 1024);
  if (!parsed.ok) return response(parsed.status, { error: parsed.error });
  const registration = validateStudentRegistration(parsed.value);
  if (!registration) return response(400, { error: "Check your name, email, international phone number and password." });

  const identityLimit = await checkRateLimits(req, [
    { name: "student-register-email-ip", requests: 3, window: "1 h", identityParts: [registration.email] },
    { name: "student-register-phone-ip", requests: 3, window: "1 h", identityParts: [registration.phone] },
  ]);
  if (identityLimit.status === "unavailable") return response(503, { error: "Registration is temporarily unavailable." });
  if (identityLimit.status === "rate_limited") return response(429, { error: "Too many registration attempts. Try again later." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize the same identity pair, while unique indexes protect each
    // individual identifier across concurrent requests.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`student-registration:${registration.email}`]);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`student-registration:${registration.phone}`]);
    const existing = await client.query(
      `SELECT 1 FROM dataquest.dq_learners
       WHERE lower(btrim(email)) = $1
          OR regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace($2, '[^0-9]', '', 'g')
       LIMIT 1`,
      [registration.email, registration.phone],
    );
    if (existing.rowCount) {
      await client.query("ROLLBACK");
      // Identical response prevents account enumeration.
      return response(202, { ok: true, message: "If your details are eligible, the company administrator will review the request." });
    }

    const passwordHash = await hashPassword(registration.password);
    const learner = await client.query(
      `INSERT INTO dataquest.dq_learners (email, full_name, role, phone, password_hash, account_status)
       VALUES ($1,$2,'student',$3,$4,'pending') RETURNING id`,
      [registration.email, registration.fullName, registration.phone, passwordHash],
    );
    await client.query(
      "INSERT INTO dataquest.dq_student_registration_requests (learner_id, status) VALUES ($1, 'pending')",
      [learner.rows[0].id],
    );
    await client.query("COMMIT");
    return response(202, { ok: true, message: "If your details are eligible, the company administrator will review the request." });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code === "23505") {
      return response(202, { ok: true, message: "If your details are eligible, the company administrator will review the request." });
    }
    return response(503, { error: "Registration is temporarily unavailable." });
  } finally {
    client.release();
  }
}
