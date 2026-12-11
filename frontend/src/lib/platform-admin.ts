import "server-only";
import { currentUser } from "@/lib/auth";
import { pool } from "@/lib/db";

/**
 * Returns the authenticated account only while its separate Platform
 * Administrator grant is active. Session role and membership fields are not
 * used as administrator authority. Call this for every privileged API request.
 */
export async function requirePlatformAdmin() {
  const user = await currentUser().catch(() => null);
  if (!user) return null;

  try {
    const result = await pool.query(
      `SELECT 1
       FROM dataquest.dq_platform_admin_grants g
       JOIN dataquest.dq_learners l ON l.id = g.learner_id
       WHERE g.learner_id = $1 AND g.revoked_at IS NULL
         AND l.account_status = 'active'
       LIMIT 1`,
      [user.id],
    );
    return result.rowCount === 1 ? user : null;
  } catch {
    // Missing schema or database errors must deny privileged access.
    return null;
  }
}
