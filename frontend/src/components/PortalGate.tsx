"use client";
import { useEffect, useState } from "react";

export default function PortalGate({role,children}:{role:"student"|"mentor";children:React.ReactNode}){
  const [ready,setReady]=useState(false);
  useEffect(()=>{fetch("/api/auth/session",{cache:"no-store"}).then(r=>r.json()).then(({user})=>{if(user?.role!==role){window.location.replace(role==="mentor"?"/mentor/login":"/student/login");return}setReady(true)}).catch(()=>window.location.replace(role==="mentor"?"/mentor/login":"/student/login"));},[role]);
  if(!ready)return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",color:"#78859a",fontSize:13}}>Checking your sign-in…</main>;
  return <>{children}</>;
}
