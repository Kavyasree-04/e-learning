import { NextRequest,NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { SESSION_COOKIE,hashToken } from "@/lib/auth";
export const runtime="nodejs";
export async function POST(req:NextRequest){const token=req.cookies.get(SESSION_COOKIE)?.value;if(token)await pool.query("DELETE FROM dataquest.dq_auth_sessions WHERE token_hash=$1",[hashToken(token)]).catch(()=>{});const res=NextResponse.json({ok:true});res.cookies.set(SESSION_COOKIE,"",{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:0});return res}
