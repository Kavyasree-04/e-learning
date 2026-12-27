import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { resolveOptionalRoleUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { readJsonObject } from "@/lib/request-body";
import { normalizeStudentPhone } from "@/lib/student-registration";

export const runtime = "nodejs";

type ProfileRow = {
  email: string;
  full_name: string;
  phone: string | null;
  role: "student" | "mentor";
};

function profileResponse(profile: ProfileRow) {
  return {
    full_name: profile.full_name,
    email: profile.email,
    phone: profile.phone ?? "",
    role: profile.role,
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await resolveOptionalRoleUser(
      request.nextUrl.searchParams.getAll("role")
    );
    if (auth.status === "invalid_role") {
      return NextResponse.json(
        { error: "A valid role is required." },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    if (auth.status === "ambiguous") {
      return NextResponse.json(
        {
          error:
            "Both student and mentor sessions are active. Select Student or Mentor to continue.",
        },
        { status: 409, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    if (auth.status !== "ok") {
      return NextResponse.json(
        { error: "Sign-in required." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    const user = auth.user;

    const result = await pool.query<ProfileRow>(
      "SELECT email, full_name, phone, role FROM dataquest.dq_learners WHERE id=$1 AND account_status='active'",
      [user.id],
    );
    const profile = result.rows[0];
    if (!profile) return NextResponse.json({ error: "Sign-in required." }, { status: 401 });

    return NextResponse.json({ profile: profileResponse(profile) });
  } catch {
    return NextResponse.json({ error: "Could not load your profile." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!isTrustedOrigin(request.headers.get("origin"), hostHeader)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const auth = await resolveOptionalRoleUser(
      request.nextUrl.searchParams.getAll("role")
    );
    if (auth.status === "invalid_role") {
      return NextResponse.json(
        { error: "A valid role is required." },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    if (auth.status === "ambiguous") {
      return NextResponse.json(
        {
          error:
            "Both student and mentor sessions are active. Select Student or Mentor to continue.",
        },
        { status: 409, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    if (auth.status !== "ok") {
      return NextResponse.json(
        { error: "Sign-in required." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    const user = auth.user;

    const parsed = await readJsonObject(request, 2 * 1024);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

    const body = parsed.value;
    const fields = Object.keys(body);
    if (fields.some((field) => field !== "full_name" && field !== "phone")) {
      return NextResponse.json({ error: "Only full_name and phone may be updated." }, { status: 400 });
    }
    if (
      !Object.prototype.hasOwnProperty.call(body, "full_name") ||
      !Object.prototype.hasOwnProperty.call(body, "phone")
    ) {
      return NextResponse.json({ error: "Full name and phone are required." }, { status: 400 });
    }
    if (typeof body.full_name !== "string" || typeof body.phone !== "string") {
      return NextResponse.json({ error: "Full name and phone must be strings." }, { status: 400 });
    }

    const fullName = body.full_name.normalize("NFC").trim().replace(/\s+/gu, " ");
    const rawPhone = body.phone.trim();
    const phone = rawPhone ? normalizeStudentPhone(rawPhone) : "";
    if (
      fullName.length < 2 ||
      fullName.length > 100 ||
      /[\u0000-\u001f\u007f-\u009f]/u.test(fullName)
    ) {
      return NextResponse.json({ error: "Full name must be between 2 and 100 characters." }, { status: 400 });
    }
    if (rawPhone && !phone) return NextResponse.json({ error: "Enter an international phone number with its country code, or leave it blank." }, { status: 400 });

    const result = await pool.query<ProfileRow>(
      "UPDATE dataquest.dq_learners SET full_name=$1, phone=$2 " +
        "WHERE id=$3 AND account_status='active' " +
        "RETURNING email, full_name, phone, role",
      [fullName, phone || null, user.id],
    );
    const profile = result.rows[0];
    if (!profile) return NextResponse.json({ error: "Sign-in required." }, { status: 401 });

    return NextResponse.json({ profile: profileResponse(profile) });
  } catch {
    return NextResponse.json({ error: "Could not update your profile." }, { status: 503 });
  }
}

export async function POST() {
  return NextResponse.json({ error: "Use PATCH to update your profile." }, { status: 405 });
}
