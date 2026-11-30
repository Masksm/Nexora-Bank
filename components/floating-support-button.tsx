"use client";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { MessageCircle } from "lucide-react";

export function FloatingSupportButton() {
  const [position,setPosition]=useState({right:18,bottom:112});
  const [dragging,setDragging]=useState(false);
  const start=useRef({x:0,y:0,right:18,bottom:112,moved:false});
  function pointerDown(event:ReactPointerEvent<HTMLButtonElement>){
    start.current={x:event.clientX,y:event.clientY,right:position.right,bottom:position.bottom,moved:false};
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function pointerMove(event:React.PointerEvent<HTMLButtonElement>){
    if(!dragging)return;
    const dx=event.clientX-start.current.x,dy=event.clientY-start.current.y;
    if(Math.abs(dx)+Math.abs(dy)>5)start.current.moved=true;
    if(start.current.moved){
      setPosition({right:Math.max(8,Math.min(window.innerWidth-70,start.current.right-dx)),bottom:Math.max(90,Math.min(window.innerHeight-80,start.current.bottom-dy))});
    }
  }
  function pointerUp(){setDragging(false);}
  return <div className="nexora-floating-support" style={{right:position.right,bottom:position.bottom}}>
    <Link href="/dashboard/help" className="nexora-floating-support-label">Need help? Chat with admin</Link>
    <button type="button" aria-label="Move support chat button" title="Drag to move, tap to open support"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}
      onClick={(event)=>{if(start.current.moved){event.preventDefault();return;}window.location.href="/dashboard/help";}}
      className={dragging?"is-dragging":""}><MessageCircle size={23}/></button>
  </div>;
}
