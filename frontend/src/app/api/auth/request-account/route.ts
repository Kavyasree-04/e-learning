import { NextRequest, NextResponse } from "next/server";
import { checkRateLimits } from "@/lib/rate-limit";
import { isTrustedOrigin } from "@/lib/csrf";
import { readJsonObject } from "@/lib/request-body";

export const runtime = "nodejs";

const response = (status = 200, headers?: HeadersInit) => NextResponse.json(
  {
    ok: true,
    message: "Accounts are provided by your company administrator. Contact them to request access.",
  },
  {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  },
);

/**
 * Public account self-registration is disabled for this private company LMS.
 * This endpoint remains as a safe compatibility response for existing links,
 * but it never reads account identifiers or writes to the database.
 */
export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request.headers.get("origin"))) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rateLimit = await checkRateLimits(request, [
    { name: "account-request-ip", requests: 5, window: "1 h" },
  ]);
  if (rateLimit.status === "unavailable") return response(503);
  if (rateLimit.status === "rate_limited") {
    return response(429, { "Retry-After": String(rateLimit.retryAfterSeconds) });
  }

  // Keep the legacy endpoint bounded and require the former JSON request
  // shape, while ignoring all submitted fields and returning no account data.
  const parsed = await readJsonObject(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return response();
}
