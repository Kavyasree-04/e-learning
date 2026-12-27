import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_REASON_LEN = 3;
const MAX_REASON_LEN = 500;

type AuthMentor = {
  id: string;
  email: string;
  full_name: string;
  role: string;
};

type DeviceRow = {
  id: string;
  slot_number: number;
  device_label: string;
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  active_session_count: number;
};

type SecurityEventRow = {
  id: string;
  event_type: string;
  severity: string;
  device_label: string | null;
  details: Record<string, unknown> | null;
  acknowledged_at: string | null;
  created_at: string;
  acknowledged_by_email: string | null;
  acknowledged_by_name: string | null;
};

type LockedDeviceRow = {
  id: string;
  learner_id: string;
  slot_number: number;
  device_label: string;
  revoked_at: string | null;
  learner_email: string;
  learner_name: string;
  learner_role: string;
};

const SENSITIVE_KEY_RE =
  /(token|hash|secret|password|^(?:last_|client_|remote_|source_)?ip(?:_?addr(?:ess)?)?$)/i;

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item));
  }
  if (value && typeof value === "object") {
    const safe: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(key)) continue;
      safe[key] = sanitizeValue(entry);
    }
    return safe;
  }
  return value;
}

function sanitizeDetails(details: unknown): Record<string, unknown> {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return {};
  }
  return sanitizeValue(details) as Record<string, unknown>;
}

async function requireMentor(): Promise<
  { ok: true; mentor: AuthMentor } | { ok: false; response: NextResponse }
> {
  try {
    const user = await currentUser("mentor");
    if (user?.role !== "mentor") {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Mentor sign-in required." },
          { status: 401 }
        ),
      };
    }
    return { ok: true, mentor: user as AuthMentor };
  } catch (err) {
    console.error("Mentor auth check failed", err);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication service is temporarily unavailable." },
        { status: 503 }
      ),
    };
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireMentor();
  if (!auth.ok) return auth.response;

  const learnerEmail = String(
    req.nextUrl.searchParams.get("learnerEmail") ?? ""
  )
    .trim()
    .toLowerCase();

  if (!EMAIL_RE.test(learnerEmail)) {
    return NextResponse.json(
      { error: "A valid student email is required." },
      { status: 400 }
    );
  }

  try {
    const learnerRes = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
    }>(
      `SELECT id, email, full_name, role
       FROM dataquest.dq_learners
       WHERE email = $1`,
      [learnerEmail]
    );

    if (!learnerRes.rowCount) {
      return NextResponse.json(
        { error: "Student account not found." },
        { status: 404 }
      );
    }

    const learner = learnerRes.rows[0];
    if (learner.role !== "student" || learner.id === auth.mentor.id) {
      return NextResponse.json(
        { error: "Device management is available only for student accounts." },
        { status: 403 }
      );
    }

    const [devicesRes, eventsRes, legacyRes] = await Promise.all([
      pool.query<DeviceRow>(
        `SELECT d.id,
                d.slot_number,
                d.device_label,
                d.created_at,
                d.last_seen_at,
                d.revoked_at,
                COUNT(s.token_hash) FILTER (WHERE s.expires_at > now())::int AS active_session_count
         FROM dataquest.dq_trusted_devices d
         LEFT JOIN dataquest.dq_auth_sessions s
           ON s.device_id = d.id
          AND s.learner_id = d.learner_id
         WHERE d.learner_id = $1
         GROUP BY d.id
         ORDER BY (d.revoked_at IS NULL) DESC, d.slot_number ASC, d.created_at DESC`,
        [learner.id]
      ),
      pool.query<SecurityEventRow>(
        `SELECT e.id,
                e.event_type,
                e.severity,
                e.device_label,
                e.details,
                e.acknowledged_at,
                e.created_at,
                ack.email AS acknowledged_by_email,
                ack.full_name AS acknowledged_by_name
         FROM dataquest.dq_security_events e
         LEFT JOIN dataquest.dq_learners ack
           ON ack.id = e.acknowledged_by
         WHERE e.learner_id = $1
         ORDER BY e.created_at DESC
         LIMIT 25`,
        [learner.id]
      ),
      pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM dataquest.dq_auth_sessions
         WHERE learner_id = $1
           AND device_id IS NULL
           AND expires_at > now()`,
        [learner.id]
      ),
    ]);

    return NextResponse.json({
      learner: {
        email: learner.email,
        name: learner.full_name,
      },
      devices: devicesRes.rows.map((d) => ({
        id: d.id,
        slot_number: Number(d.slot_number),
        device_label: d.device_label,
        status: d.revoked_at ? "revoked" : "active",
        created_at: d.created_at,
        last_seen_at: d.last_seen_at,
        revoked_at: d.revoked_at,
        active_session_count: d.active_session_count,
      })),
      events: eventsRes.rows.map((e) => ({
        id: e.id,
        event_type: e.event_type,
        severity: e.severity,
        device_label: e.device_label,
        details: sanitizeDetails(e.details),
        acknowledged_at: e.acknowledged_at,
        acknowledged_by_email: e.acknowledged_by_email,
        acknowledged_by_name: e.acknowledged_by_name,
        created_at: e.created_at,
      })),
      legacySessionCount: legacyRes.rows[0]?.count ?? 0,
    });
  } catch (err) {
    console.error("Load student devices failed", err);
    return NextResponse.json(
      { error: "Could not load student devices right now." },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireMentor();
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const action =
    body.action === undefined ? "revoke" : String(body.action).trim();
  if (action !== "revoke") {
    return NextResponse.json(
      { error: "Unsupported device action." },
      { status: 400 }
    );
  }

  const deviceId = String(body.deviceId ?? "").trim();
  if (!UUID_RE.test(deviceId)) {
    return NextResponse.json(
      { error: "A valid device ID is required." },
      { status: 400 }
    );
  }

  const reason = String(body.reason ?? "")
    .trim()
    .slice(0, MAX_REASON_LEN);
  if (reason.length < MIN_REASON_LEN) {
    return NextResponse.json(
      {
        error: `Please provide a revocation reason (at least ${MIN_REASON_LEN} characters).`,
      },
      { status: 400 }
    );
  }

  const expectedEmail = String(body.learnerEmail ?? "")
    .trim()
    .toLowerCase();
  if (!EMAIL_RE.test(expectedEmail)) {
    return NextResponse.json(
      { error: "A valid student email is required." },
      { status: 400 }
    );
  }

  const client = await pool.connect();
  let inTx = false;
  try {
    await client.query("BEGIN");
    inTx = true;

    const lockedRes = await client.query<LockedDeviceRow>(
      `SELECT d.id,
              d.learner_id,
              d.slot_number,
              d.device_label,
              d.revoked_at,
              l.email AS learner_email,
              l.full_name AS learner_name,
              l.role AS learner_role
       FROM dataquest.dq_trusted_devices d
       JOIN dataquest.dq_learners l
         ON l.id = d.learner_id
       WHERE d.id = $1
       FOR UPDATE OF d`,
      [deviceId]
    );

    if (!lockedRes.rowCount) {
      await client.query("ROLLBACK");
      inTx = false;
      return NextResponse.json(
        { error: "Registered device not found." },
        { status: 404 }
      );
    }

    const target = lockedRes.rows[0];
    if (
      target.learner_role !== "student" ||
      target.learner_id === auth.mentor.id
    ) {
      await client.query("ROLLBACK");
      inTx = false;
      return NextResponse.json(
        { error: "Only student devices can be revoked." },
        { status: 403 }
      );
    }

    if (target.learner_email.toLowerCase() !== expectedEmail) {
      await client.query("ROLLBACK");
      inTx = false;
      return NextResponse.json(
        { error: "Device does not belong to the selected student." },
        { status: 403 }
      );
    }

    if (target.revoked_at) {
      await client.query("ROLLBACK");
      inTx = false;
      return NextResponse.json(
        { error: "This device has already been revoked." },
        { status: 409 }
      );
    }

    const revokeRes = await client.query<{ revoked_at: string }>(
      `UPDATE dataquest.dq_trusted_devices
       SET revoked_at = now()
       WHERE id = $1
         AND learner_id = $2
         AND revoked_at IS NULL
       RETURNING revoked_at`,
      [target.id, target.learner_id]
    );

    if (!revokeRes.rowCount) {
      await client.query("ROLLBACK");
      inTx = false;
      return NextResponse.json(
        { error: "This device has already been revoked." },
        { status: 409 }
      );
    }

    const revokedAt = revokeRes.rows[0].revoked_at;

    // Delete only sessions tied to this exact device; preserves the other device
    // and any legacy sessions where device_id IS NULL.
    const deleteSessionsRes = await client.query(
      `DELETE FROM dataquest.dq_auth_sessions
       WHERE device_id = $1
         AND learner_id = $2`,
      [target.id, target.learner_id]
    );

    const sessionsRevoked = deleteSessionsRes.rowCount ?? 0;

    const eventDetails = {
      device_id: target.id,
      slot_number: Number(target.slot_number),
      reason,
      revoked_by_id: auth.mentor.id,
      revoked_by_email: auth.mentor.email,
      revoked_by_name: auth.mentor.full_name,
      sessions_revoked: sessionsRevoked,
      revoked_at: revokedAt,
    };

    const eventRes = await client.query<{
      id: string;
      event_type: string;
      severity: string;
      device_label: string | null;
      details: Record<string, unknown>;
      acknowledged_at: string | null;
      created_at: string;
    }>(
      `INSERT INTO dataquest.dq_security_events (
         learner_id,
         event_type,
         severity,
         device_label,
         details,
         acknowledged_at,
         acknowledged_by
       )
       VALUES ($1, 'device_revoked_by_operator', 'warning', $2, $3::jsonb, NULL, NULL)
       RETURNING id, event_type, severity, device_label, details, acknowledged_at, created_at`,
      [
        target.learner_id,
        target.device_label,
        JSON.stringify(eventDetails),
      ]
    );

    await client.query("COMMIT");
    inTx = false;

    const eventRow = eventRes.rows[0];
    return NextResponse.json({
      ok: true,
      device: {
        id: target.id,
        slot_number: Number(target.slot_number),
        device_label: target.device_label,
        status: "revoked",
        revoked_at: revokedAt,
        active_session_count: 0,
      },
      sessionsRevoked,
      event: {
        ...eventRow,
        details: sanitizeDetails(eventRow.details),
        acknowledged_by_email: null,
        acknowledged_by_name: null,
      },
    });
  } catch (err) {
    if (inTx) {
      await client.query("ROLLBACK").catch(() => { });
    }
    console.error("Revoke student device failed", err);
    return NextResponse.json(
      { error: "Could not revoke the device right now." },
      { status: 503 }
    );
  } finally {
    client.release();
  }
}
