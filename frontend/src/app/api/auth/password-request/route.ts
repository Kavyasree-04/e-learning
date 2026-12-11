import { NextRequest,NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { pool } from "@/lib/db";
import { hashToken } from "@/lib/auth";
import { readJsonObject } from "@/lib/request-body";
import { checkRateLimits } from "@/lib/rate-limit";
import { normalizeStudentEmail, normalizeStudentPhone } from "@/lib/student-registration";
export const runtime="nodejs";
const genericMessage="If an account exists, password reset instructions will be sent to its email.";
function genericResponse(status=200,retryAfterSeconds?:number){const headers=retryAfterSeconds?{"Retry-After":String(retryAfterSeconds)}:undefined;return NextResponse.json({message:genericMessage},{status,headers})}
export async function POST(req:NextRequest){
  const ipRateLimit=await checkRateLimits(req,[{name:"password-request-ip",requests:5,window:"1 h"}]);
  if(ipRateLimit.status==="unavailable")return genericResponse(503);
  if(ipRateLimit.status==="rate_limited")return genericResponse(429,ipRateLimit.retryAfterSeconds);
  const parsed=await readJsonObject(req,4*1024);if(!parsed.ok)return NextResponse.json({error:parsed.error},{status:parsed.status});const body=parsed.value;const email=normalizeStudentEmail(String(body.email??""));const phone=normalizeStudentPhone(String(body.phone??""));
  if(!email||!phone)return NextResponse.json({error:"Enter the registered email and international phone number."},{status:400});
  const rateLimit=await checkRateLimits(req,[{name:"password-request-identity-ip",requests:3,window:"1 h",identityParts:[email,phone]}]);
  if(rateLimit.status==="unavailable")return genericResponse(503);
  if(rateLimit.status==="rate_limited")return genericResponse(429,rateLimit.retryAfterSeconds);
  const cooldown=await checkRateLimits(req,[{name:"password-request-cooldown",requests:1,window:"60 s",identityParts:[email,phone],identityOnly:true}]);
  if(cooldown.status==="unavailable")return genericResponse(503);
  if(cooldown.status==="rate_limited")return genericResponse(429,cooldown.retryAfterSeconds);
  try{
    const user=await pool.query("SELECT id FROM dataquest.dq_learners WHERE lower(btrim(email))=$1 AND regexp_replace(phone, '[^0-9]', '', 'g')=regexp_replace($2, '[^0-9]', '', 'g')",[email,phone]);if(!user.rowCount)return genericResponse();
    const apiKey=process.env.RESEND_API_KEY;const from=process.env.MAIL_FROM;const origin=process.env.NEXT_PUBLIC_APP_URL;
    if(!apiKey||!from||!origin)return genericResponse();
    const token=randomBytes(32).toString("base64url");const digest=hashToken(token);
    await pool.query("INSERT INTO dataquest.dq_password_resets(token_hash,learner_id,expires_at) VALUES($1,$2,now()+interval '30 minutes') ON CONFLICT(token_hash) DO NOTHING",[digest,user.rows[0].id]);
    const link=`${origin.replace(/\/$/,"")}/reset-password?token=${encodeURIComponent(token)}`;
    const mail=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({from,to:[email],subject:"Reset your E-Learning Platform password",html:`<p>Use this one-time link to set a new password. It expires in 30 minutes.</p><p><a href="${link}">Set a new password</a></p><p>If you did not request this, ignore this email.</p>`})});
    if(!mail.ok){await pool.query("DELETE FROM dataquest.dq_password_resets WHERE token_hash=$1",[digest]);console.error("Reset email delivery failed");}
  }catch{console.error("Password reset request failed");}
  return genericResponse();
}
