import { NextRequest, NextResponse } from "next/server";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "@/lib/db";
import {
  STUDENT_SESSION_COOKIE,
  MENTOR_SESSION_COOKIE,
  DEVICE_COOKIE,
  hashToken,
  hashPassword,
  createDeviceToken,
} from "@/lib/auth";

export const runtime = "nodejs";

const jsonError = (error: string, status: number) =>
  NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );

function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  return (
    actual.length === expected.length && timingSafeEqual(actual, expected)
  );
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonError("Invalid sign-in request.", 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonError("Invalid sign-in request.", 400);
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const phone = String(body.phone ?? "").trim().slice(0, 32);
  const password = String(body.password ?? "");
  const role = body.role === "mentor" ? "mentor" : "student";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
    return jsonError(
      "Enter your email and a password of at least 12 characters.",
      400,
    );
  }

  if (!process.env.DATABASE_URL?.trim()) {
    console.error("Sign-in failed: DATABASE_URL is not configured.");
    return jsonError("Sign-in is temporarily unavailable.", 503);
  }

  let client: PoolClient | undefined;
  let inTransaction = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;

    let found = await client.query(
      "SELECT id,email,full_name,role,password_hash,account_status FROM dataquest.dq_learners WHERE email=$1 FOR UPDATE",
      [email],
    );
    if (!found.rowCount && role === "mentor") {
      await client.query("SELECT pg_advisory_xact_lock(551803)");
      const count = await client.query(
        "SELECT count(*)::int AS n FROM dataquest.dq_learners WHERE role='mentor'",
      );
      if (count.rows[0].n === 0 && phone.length >= 7) {
        const displayName = email.split("@")[0].slice(0, 100) || "Mentor";
        const created = await client.query(
          "INSERT INTO dataquest.dq_learners(email,full_name,phone,role,password_hash,account_status) VALUES($1,$2,$3,'mentor',$4,'active') RETURNING id,email,full_name,role,password_hash,account_status",
          [email, displayName, phone, hashPassword(password)],
        );
        found = created;
      }
    }

    const user = found.rows[0];
    if (
      !user ||
      user.account_status !== "active" ||
      user.role !== role ||
      !user.password_hash ||
      !checkPassword(password, user.password_hash)
    ) {
      await client.query("ROLLBACK");
      inTransaction = false;
      return jsonError("We couldn't sign you in with those details.", 401);
    }

    let deviceId: string | null = null;
    let newDeviceToken: string | null = null;

    if (user.role === "student") {
      const browserToken = req.cookies.get(DEVICE_COOKIE)?.value;

      if (browserToken) {
        const matchedDevice = await client.query(
          `SELECT id
           FROM dataquest.dq_trusted_devices
           WHERE learner_id = $1
             AND device_token_hash = $2
             AND revoked_at IS NULL
           FOR UPDATE`,
          [user.id, hashToken(browserToken)],
        );

        if (matchedDevice.rows[0]) {
          deviceId = matchedDevice.rows[0].id;

          await client.query(
            `UPDATE dataquest.dq_trusted_devices
             SET last_seen_at = now()
             WHERE id = $1 AND learner_id = $2`,
            [deviceId, user.id],
          );
        }
      }

      if (!deviceId) {
        const activeDevices = await client.query(
          `SELECT slot_number
           FROM dataquest.dq_trusted_devices
           WHERE learner_id = $1 AND revoked_at IS NULL
           ORDER BY slot_number`,
          [user.id],
        );

        if (activeDevices.rowCount !== null && activeDevices.rowCount >= 2) {
          await client.query("ROLLBACK");
          inTransaction = false;
          return jsonError(
            "Maximum device limit reached. You are already logged in on two devices. Please contact your mentor to remove an old device and allow access to this device.",
            403,
          );
        }

        const occupiedSlots = activeDevices.rows.map(
          (device: { slot_number: number }) => Number(device.slot_number),
        );
        const slotNumber = occupiedSlots.includes(1) ? 2 : 1;

        newDeviceToken = createDeviceToken();

        const enrolledDevice = await client.query(
          `INSERT INTO dataquest.dq_trusted_devices
           (learner_id, slot_number, device_token_hash, device_label)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [user.id, slotNumber, hashToken(newDeviceToken), "Browser device"],
        );

        deviceId = enrolledDevice.rows[0].id;
      }
    }

    const token = randomBytes(32).toString("base64url");
    const digest = hashToken(token);
    await client.query(
      `INSERT INTO dataquest.dq_auth_sessions
       (token_hash, learner_id, expires_at, device_id)
       VALUES ($1, $2, now() + interval '7 days', $3)`,
      [digest, user.id, deviceId],
    );
    await client.query(
      "UPDATE dataquest.dq_learners SET last_active_at=now() WHERE id=$1",
      [user.id],
    );
    await client.query("COMMIT");
    inTransaction = false;

    const response = NextResponse.json(
      {
        user: { email: user.email, name: user.full_name, role: user.role },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
    response.cookies.set(
      user.role === "mentor"
        ? MENTOR_SESSION_COOKIE
        : STUDENT_SESSION_COOKIE,
      token,
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      },
    );

    if (newDeviceToken) {
      response.cookies.set(DEVICE_COOKIE, newDeviceToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }

    return response;
  } catch (e) {
    if (client && inTransaction) {
      await client.query("ROLLBACK").catch(() => {});
    }
    const code =
      e && typeof e === "object" && "code" in e
        ? String((e as { code?: unknown }).code)
        : "UNKNOWN";
    console.error("Sign-in failed", { code });
    return jsonError("Sign-in is temporarily unavailable.", 503);
  } finally {
    client?.release();
  }
}
