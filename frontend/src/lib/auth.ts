import "server-only";
import { createHash,randomBytes,scrypt,timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";

export const SESSION_COOKIE="elearn_session";
export const MAX_PASSWORD_LENGTH=128;
export function hashToken(token:string){return createHash("sha256").update(token).digest("hex")}
function derivePasswordKey(password:string,salt:string){return new Promise<Buffer>((resolve,reject)=>{scrypt(password,salt,64,(error,key)=>{if(error)reject(error);else resolve(key as Buffer)})})}
export async function hashPassword(password:string){const salt=randomBytes(16).toString("hex");const key=await derivePasswordKey(password,salt);return `${salt}:${key.toString("hex")}`}
export async function verifyPassword(password:string,stored:string){const [salt,key]=stored.split(":");if(!salt||!key)return false;const actual=await derivePasswordKey(password,salt);const expected=Buffer.from(key,"hex");return actual.length===expected.length&&timingSafeEqual(actual,expected)}
export async function currentUser(){
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token)return null;
  const result=await pool.query(`SELECT l.id,l.email,l.full_name,l.role,s.active_membership_id AS "activeMembershipId" FROM dataquest.dq_auth_sessions s JOIN dataquest.dq_learners l ON l.id=s.learner_id WHERE s.token_hash=$1 AND s.expires_at>now() AND l.account_status='active'`,[hashToken(token)]);
  return result.rows[0]??null;
}

export type OrganizationContext = {
  id: string;
  email: string;
  full_name: string;
  membershipId: string;
  organizationId: string;
  membershipRole: "student" | "mentor";
};

export async function currentOrganizationContext(): Promise<OrganizationContext | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const result = await pool.query<OrganizationContext>(
    `SELECT l.id, l.email, l.full_name,
            m.id AS "membershipId", o.id AS "organizationId", m.role AS "membershipRole"
     FROM dataquest.dq_auth_sessions s
     JOIN dataquest.dq_learners l ON l.id = s.learner_id
     JOIN dataquest.dq_organization_memberships m
       ON m.id = s.active_membership_id AND m.learner_id = s.learner_id
     JOIN dataquest.dq_organizations o ON o.id = m.organization_id
     WHERE s.token_hash = $1 AND s.expires_at > now()
       AND l.account_status = 'active'
       AND m.status = 'active' AND o.status = 'approved'`,
    [hashToken(token)],
  );
  return result.rows[0] ?? null;
}
