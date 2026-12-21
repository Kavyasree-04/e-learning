import { NextRequest,NextResponse } from "next/server";
import { randomBytes,scryptSync,timingSafeEqual } from "node:crypto";
import { pool } from "@/lib/db";
import { SESSION_COOKIE,hashToken,hashPassword } from "@/lib/auth";

export const runtime="nodejs";
function checkPassword(password:string,stored:string){const [salt,key]=stored.split(":");if(!salt||!key)return false;const actual=scryptSync(password,salt,64);const expected=Buffer.from(key,"hex");return actual.length===expected.length&&timingSafeEqual(actual,expected)}
export async function POST(req:NextRequest){
  const body=await req.json();const email=String(body.email??"").trim().toLowerCase();const phone=String(body.phone??"").trim().slice(0,32);const password=String(body.password??"");const role=body.role==="mentor"?"mentor":"student";
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12)return NextResponse.json({error:"Enter your email and a password of at least 12 characters."},{status:400});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    let found=await client.query("SELECT id,email,full_name,role,password_hash,account_status FROM dataquest.dq_learners WHERE email=$1 FOR UPDATE",[email]);
    if(!found.rowCount&&role==="mentor"){
      await client.query("SELECT pg_advisory_xact_lock(551803)");
      const count=await client.query("SELECT count(*)::int AS n FROM dataquest.dq_learners WHERE role='mentor'");
      if(count.rows[0].n===0&&phone.length>=7){const displayName=email.split("@")[0].slice(0,100)||"Mentor";const created=await client.query("INSERT INTO dataquest.dq_learners(email,full_name,phone,role,password_hash,account_status) VALUES($1,$2,$3,'mentor',$4,'active') RETURNING id,email,full_name,role,password_hash,account_status",[email,displayName,phone,hashPassword(password)]);found=created;}
    }
    const user=found.rows[0];
    if(!user||user.account_status!=="active"||user.role!==role||!user.password_hash||!checkPassword(password,user.password_hash)){
      await client.query("ROLLBACK");return NextResponse.json({error:"We couldn't sign you in with those details."},{status:401});
    }
    const token=randomBytes(32).toString("base64url");const digest=hashToken(token);
    await client.query("INSERT INTO dataquest.dq_auth_sessions(token_hash,learner_id,expires_at) VALUES($1,$2,now()+interval '7 days')",[digest,user.id]);
    await client.query("UPDATE dataquest.dq_learners SET last_active_at=now() WHERE id=$1",[user.id]);await client.query("COMMIT");
    const response=NextResponse.json({user:{email:user.email,name:user.full_name,role:user.role}});response.cookies.set(SESSION_COOKIE,token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:60*60*24*7});return response;
  }catch(e){await client.query("ROLLBACK");console.error("Sign-in failed",e);return NextResponse.json({error:"Sign-in is temporarily unavailable."},{status:503});}finally{client.release()}
}
