import { createHash,randomBytes,scryptSync } from "node:crypto";
import { cookies } from "next/headers";
import { pool } from "@/lib/db";

export const SESSION_COOKIE="elearn_session";
export function hashToken(token:string){return createHash("sha256").update(token).digest("hex")}
export function hashPassword(password:string){const salt=randomBytes(16).toString("hex");return `${salt}:${scryptSync(password,salt,64).toString("hex")}`}
export async function currentUser(){
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token)return null;
  const result=await pool.query(`SELECT l.id,l.email,l.full_name,l.role FROM dataquest.dq_auth_sessions s JOIN dataquest.dq_learners l ON l.id=s.learner_id WHERE s.token_hash=$1 AND s.expires_at>now()`,[hashToken(token)]);
  return result.rows[0]??null;
}
