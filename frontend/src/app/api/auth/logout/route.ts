import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import {
  SESSION_COOKIE,
  STUDENT_SESSION_COOKIE,
  MENTOR_SESSION_COOKIE,
  hashToken,
} from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const roleValues = req.nextUrl.searchParams.getAll("role");
  const role = roleValues.length === 1 ? roleValues[0] : null;

  if (role !== "student" && role !== "mentor") {
    return NextResponse.json(
      { error: "A valid role is required." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const cookieName =
    role === "mentor" ? MENTOR_SESSION_COOKIE : STUDENT_SESSION_COOKIE;

  const roleCookieToken = req.cookies.get(cookieName)?.value;
  const legacyCookieToken = req.cookies.get(SESSION_COOKIE)?.value;
  const token = roleCookieToken || legacyCookieToken;

  if (token) {
    await pool
      .query(
        `DELETE FROM dataquest.dq_auth_sessions s
         USING dataquest.dq_learners l
         WHERE s.learner_id = l.id
           AND s.token_hash = $1
           AND l.role = $2`,
        [hashToken(token), role],
      )
      .catch(() => {});
  }

  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );

  const clearOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };

  response.cookies.set(cookieName, "", clearOptions);
  if (!roleCookieToken && legacyCookieToken) {
    response.cookies.set(SESSION_COOKIE, "", clearOptions);
  }

  return response;
}
