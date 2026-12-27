import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const roleValues = request.nextUrl.searchParams.getAll("role");
    const role = roleValues.length === 1 ? roleValues[0] : null;

    if (role !== "student" && role !== "mentor") {
      return NextResponse.json(
        { error: "A valid role is required." },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const user = await currentUser(role);

    return NextResponse.json(
      {
        user: user
          ? {
              email: user.email,
              name: user.full_name,
              role: user.role,
            }
          : null,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json(
      { user: null },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
