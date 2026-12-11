import { NextRequest,NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { SESSION_COOKIE,hashToken } from "@/lib/auth";
import { isTrustedOrigin } from "@/lib/csrf";
export const runtime="nodejs";
export async function POST(req:NextRequest){
  if(!isTrustedOrigin(req.headers.get("origin")))return NextResponse.json({error:"Forbidden."},{status:403});
  const token=req.cookies.get(SESSION_COOKIE)?.value;
  let deletionFailed=false;
  if(token){
    try{await pool.query("DELETE FROM dataquest.dq_auth_sessions WHERE token_hash=$1",[hashToken(token)])}
    catch{deletionFailed=true}
  }
  const res=deletionFailed
    ?NextResponse.json({error:"Logout could not be fully completed."},{status:503})
    :NextResponse.json({ok:true});
  res.cookies.set(SESSION_COOKIE,"",{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:0});
  return res;
}
