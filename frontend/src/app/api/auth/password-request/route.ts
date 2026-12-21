import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { pool } from "@/lib/db";
import { hashToken } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const email = String(body.email ?? "").trim().toLowerCase();
  const phone = String(body.phone ?? "").trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 7) {
    return NextResponse.json(
      { error: "Enter a valid email address and phone number." },
      { status: 400 }
    );
  }

  try {
    const user = await pool.query(
      "SELECT id, role, account_status FROM dataquest.dq_learners WHERE email=$1 AND phone=$2",
      [email, phone]
    );

    if (!user.rowCount) {
      return NextResponse.json(
        { error: "No account matched that email and phone number." },
        { status: 401 }
      );
    }

    if (user.rows[0].account_status !== "active") {
      return NextResponse.json(
        { error: "This account is not active yet." },
        { status: 403 }
      );
    }

    const token = randomBytes(32).toString("base64url");
    const digest = hashToken(token);
    await pool.query(
      "INSERT INTO dataquest.dq_password_resets(token_hash,learner_id,expires_at) VALUES($1,$2,now()+interval '15 minutes') ON CONFLICT(token_hash) DO NOTHING",
      [digest, user.rows[0].id]
    );

    return NextResponse.json({
      verified: true,
      token,
      role: user.rows[0].role,
    });
  } catch (e) {
    console.error("Account verification failed", e);
    return NextResponse.json(
      { error: "Could not verify your account right now." },
      { status: 503 }
    );
  }
}
