import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { SESSION_COOKIE, hashToken, verifyPassword, MAX_PASSWORD_LENGTH } from "@/lib/auth";
import { readJsonObject } from "@/lib/request-body";
import { isTrustedOrigin } from "@/lib/csrf";
import { checkRateLimits } from "@/lib/rate-limit";
import { normalizeLoginIdentifier } from "@/lib/student-registration";
import type { PoolClient } from "pg";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!isTrustedOrigin(req.headers.get("origin"))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const ipRateLimit = await checkRateLimits(req, [{ name: "login-ip", requests: 30, window: "15 m" }]);
  if (ipRateLimit.status === "unavailable") {
    return NextResponse.json({ error: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
  if (ipRateLimit.status === "rate_limited") {
    return NextResponse.json({ error: "Too many requests. Please try again later." }, {
      status: 429,
      headers: { "Retry-After": String(ipRateLimit.retryAfterSeconds) },
    });
  }

  const parsed = await readJsonObject(req, 4 * 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = parsed.value;
  const identifier = String(body.email ?? "");
  const normalized = normalizeLoginIdentifier(identifier);
  const password = String(body.password ?? "");
  const requestedRole = body.role === "mentor" ? "mentor" : "student";
  if (!normalized ||
      password.length < 12 || password.length > MAX_PASSWORD_LENGTH) {
    return NextResponse.json({ error: "Enter a valid email or phone number and a password between 12 and 128 characters." }, { status: 400 });
  }
  const identifierKey = normalized.email ?? normalized.phone!;

  const rateLimit = await checkRateLimits(req, [{
    name: "login-email-ip", requests: 5, window: "15 m", identityParts: [identifierKey],
  }]);
  if (rateLimit.status === "unavailable") {
    return NextResponse.json({ error: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
  if (rateLimit.status === "rate_limited") {
    return NextResponse.json({ error: "Too many requests. Please try again later." }, {
      status: 429,
      headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
    });
  }

  let client: PoolClient | null = null;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const found = normalized.email
      ? await client.query(
        "SELECT id,email,full_name,role,password_hash,account_status FROM dataquest.dq_learners WHERE lower(btrim(email))=$1 FOR UPDATE",
        [normalized.email],
      )
      : await client.query(
        "SELECT id,email,full_name,role,password_hash,account_status FROM dataquest.dq_learners WHERE regexp_replace(phone, '[^0-9]', '', 'g')=regexp_replace($1, '[^0-9]', '', 'g') FOR UPDATE",
        [normalized.phone],
      );
    const user = found.rows[0];
    if (!user || user.account_status !== "active" || !user.password_hash ||
        !(await verifyPassword(password, user.password_hash))) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "We couldn't sign you in with those details." }, { status: 401 });
    }

    // The login form's role is only a legacy sign-in selector. Tenant role and
    // membership are determined from database state, never from the request.
    const memberships = await client.query(
      "SELECT m.id,m.role,o.name AS organization_name,o.slug AS organization_slug FROM dataquest.dq_organization_memberships m JOIN dataquest.dq_organizations o ON o.id=m.organization_id WHERE m.learner_id=$1 AND m.status='active' AND o.status='approved' ORDER BY o.name,o.slug,m.id FOR SHARE OF m,o",
      [user.id],
    );
    if (memberships.rows.length === 0 && user.role !== requestedRole) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "We couldn't sign you in with those details." }, { status: 401 });
    }

    const selectedMembership = memberships.rows.length === 1 ? memberships.rows[0] : null;
    const token = randomBytes(32).toString("base64url");
    const digest = hashToken(token);
    await client.query(
      "INSERT INTO dataquest.dq_auth_sessions(token_hash,learner_id,expires_at,active_membership_id) VALUES($1,$2,now()+interval '7 days',$3)",
      [digest, user.id, selectedMembership?.id ?? null],
    );
    await client.query("UPDATE dataquest.dq_learners SET last_active_at=now() WHERE id=$1", [user.id]);
    await client.query("COMMIT");

    const effectiveRole = selectedMembership?.role ?? user.role;
    const response = NextResponse.json({
      user: { email: user.email, name: user.full_name, role: effectiveRole },
      membershipSelectionRequired: memberships.rows.length > 1,
    }, { headers: { "Cache-Control": "private, no-store" } });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "Sign-in is temporarily unavailable." }, { status: 503 });
  } finally {
    client?.release();
  }
}
