import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { hashToken, hashPassword, MAX_PASSWORD_LENGTH } from "@/lib/auth";
import { readJsonObject } from "@/lib/request-body";
import { checkRateLimits } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const ipRateLimit = await checkRateLimits(req, [
    { name: "password-reset-ip", requests: 20, window: "15 m" },
  ]);
  if (ipRateLimit.status === "unavailable") {
    return NextResponse.json({ error: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
  if (ipRateLimit.status === "rate_limited") {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429, headers: { "Retry-After": String(ipRateLimit.retryAfterSeconds) } },
    );
  }

  const parsed = await readJsonObject(req, 8 * 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  const body = parsed.value;
  const token = String(body.token ?? "");
  const password = String(body.password ?? "");
  if (!token || password.length < 12 || password.length > MAX_PASSWORD_LENGTH) {
    return NextResponse.json(
      { error: "Use a valid reset link and a password between 12 and 128 characters." },
      { status: 400 },
    );
  }

  const identityRateLimit = await checkRateLimits(req, [
    { name: "password-reset-token-ip", requests: 5, window: "15 m", identityParts: [token] },
  ]);
  if (identityRateLimit.status === "unavailable") {
    return NextResponse.json({ error: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
  if (identityRateLimit.status === "rate_limited") {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429, headers: { "Retry-After": String(identityRateLimit.retryAfterSeconds) } },
    );
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT learner_id FROM dataquest.dq_password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE",
      [hashToken(token)],
    );
    if (!found.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This reset link has expired or was already used." }, { status: 400 });
    }

    const id = found.rows[0].learner_id;
    await client.query("UPDATE dataquest.dq_learners SET password_hash=$1 WHERE id=$2", [await hashPassword(password), id]);
    await client.query("UPDATE dataquest.dq_password_resets SET used_at=now() WHERE token_hash=$1", [hashToken(token)]);
    await client.query("DELETE FROM dataquest.dq_auth_sessions WHERE learner_id=$1", [id]);
    await client.query("COMMIT");
    return NextResponse.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Password reset failed", error);
    return NextResponse.json({ error: "Could not update the password." }, { status: 503 });
  } finally {
    client.release();
  }
}
