import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
export const runtime="nodejs";
export async function GET(){try{const user=await currentUser();return NextResponse.json({user:user?{email:user.email,name:user.full_name,role:user.role}:null})}catch{return NextResponse.json({user:null},{status:503})}}
