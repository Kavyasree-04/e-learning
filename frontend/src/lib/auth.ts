import { createHash, randomBytes, scryptSync } from "node:crypto";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";

export const SESSION_COOKIE = "elearn_session";
export const STUDENT_SESSION_COOKIE = "elearn_student_session";
export const MENTOR_SESSION_COOKIE = "elearn_mentor_session";
export const DEVICE_COOKIE = "elearn_device";

export type AuthUser = {
  id: string;
  email: string;
  full_name: string;
  role: "student" | "mentor";
};

export type OptionalRoleAuthResult =
  | { status: "ok"; user: AuthUser }
  | { status: "invalid_role" }
  | { status: "unauthenticated" }
  | { status: "ambiguous" };

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createDeviceToken() {
  return randomBytes(32).toString("base64url");
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export async function currentUser(
  expectedRole: "student" | "mentor",
): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const roleCookie =
    expectedRole === "mentor"
      ? MENTOR_SESSION_COOKIE
      : STUDENT_SESSION_COOKIE;

  const token =
    cookieStore.get(roleCookie)?.value ||
    cookieStore.get(SESSION_COOKIE)?.value;

  if (!token) return null;

  const result = await pool.query<AuthUser>(
    `SELECT
       l.id,
       l.email,
       l.full_name,
       l.role
     FROM dataquest.dq_auth_sessions s
     JOIN dataquest.dq_learners l
       ON l.id = s.learner_id
     LEFT JOIN dataquest.dq_trusted_devices d
       ON d.id = s.device_id
      AND d.learner_id = s.learner_id
     WHERE s.token_hash = $1
       AND s.expires_at > now()
       AND l.role = $2
       AND l.account_status = 'active'
       AND (
         s.device_id IS NULL
         OR (d.id IS NOT NULL AND d.revoked_at IS NULL)
       )`,
    [hashToken(token), expectedRole],
  );

  return result.rows[0] ?? null;
}

export async function resolveOptionalRoleUser(
  roleValues: string[],
): Promise<OptionalRoleAuthResult> {
  if (roleValues.length > 1) {
    return { status: "invalid_role" };
  }
  if (roleValues.length === 1) {
    const role = roleValues[0];
    if (role !== "student" && role !== "mentor") {
      return { status: "invalid_role" };
    }
    const user = await currentUser(role);
    return user ? { status: "ok", user } : { status: "unauthenticated" };
  }

  const [student, mentor] = await Promise.all([
    currentUser("student"),
    currentUser("mentor"),
  ]);
  if (student && mentor) {
    return student.id === mentor.id
      ? { status: "ok", user: student }
      : { status: "ambiguous" };
  }
  const user = student ?? mentor;
  return user ? { status: "ok", user } : { status: "unauthenticated" };
}
