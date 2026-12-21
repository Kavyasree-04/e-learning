import { NextRequest,NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
export const runtime="nodejs";
export async function POST(req:NextRequest){
 const b=await req.json();const name=String(b.name??"").trim().slice(0,100);const email=String(b.email??"").trim().toLowerCase();const phone=String(b.phone??"").trim().slice(0,32);const password=String(b.password??"");
 if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||phone.length<7||password.length<12)return NextResponse.json({error:"Enter your name, a valid email, phone number, and a password of at least 12 characters."},{status:400});
 try{await pool.query(`INSERT INTO dataquest.dq_learners(email,full_name,phone,role,password_hash,account_status) VALUES($1,$2,$3,'student',$4,'pending')`,[email,name,phone,hashPassword(password)]);return NextResponse.json({ok:true,message:"Your account request was sent to the mentor for approval."},{status:201})}
 catch(e){if((e as {code?:string})?.code==="23505")return NextResponse.json({error:"An account or request already exists for this email."},{status:409});console.error("Student account request failed",e);return NextResponse.json({error:"Could not submit the account request."},{status:503})}
}
