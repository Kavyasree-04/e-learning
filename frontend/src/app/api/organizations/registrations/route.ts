import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
import { pool } from "@/lib/db";
import { readJsonObject } from "@/lib/request-body";
import { validateOrganizationRegistration } from "@/lib/organization-registration";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign-in required." }, { status: 401 });

    const parsed = await readJsonObject(request, 4 * 1024);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

    const body = parsed.value;
    if (Object.keys(body).some((field) => field !== "name" && field !== "slug")) {
      return NextResponse.json({ error: "Only name and slug are accepted." }, { status: 400 });
    }
    if (Object.keys(body).length !== 2) {
      return NextResponse.json({ error: "Organization name and slug are required." }, { status: 400 });
    }

    const registration = validateOrganizationRegistration(body);
    if (!registration) {
      return NextResponse.json(
        { error: "Enter a valid organization name and a slug using letters, numbers, and hyphens." },
        { status: 400 },
      );
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `INSERT INTO dataquest.dq_organizations
           (name, slug, status, registrant_learner_id)
         VALUES ($1, $2, 'pending', $3)
         RETURNING id, name, slug, status, created_at`,
        [registration.name, registration.slug, user.id],
      );
      await client.query("COMMIT");
      return NextResponse.json({ organization: result.rows[0] }, { status: 201 });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      if ((error as { code?: string })?.code === "23505") {
        return NextResponse.json({ error: "That organization slug is unavailable." }, { status: 409 });
      }
      return NextResponse.json({ error: "Could not submit organization registration." }, { status: 503 });
    } finally {
      client.release();
    }
  } catch {
    return NextResponse.json({ error: "Could not submit organization registration." }, { status: 503 });
  }
}

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign-in required." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });

    const result = await pool.query(
      `SELECT name, slug, status, created_at AS submitted_at
       FROM dataquest.dq_organizations
       WHERE registrant_learner_id = $1
       ORDER BY created_at DESC, id DESC`,
      [user.id],
    );
    return NextResponse.json({ registrations: result.rows }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json(
      { error: "Could not load organization registrations." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
