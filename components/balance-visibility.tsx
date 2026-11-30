"use client";
import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function BalanceVisibility({ value, className = "" }: { value: string; className?: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const syncVisibility = (event: Event) => setVisible(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener("nexora-balance-visibility", syncVisibility);
    return () => window.removeEventListener("nexora-balance-visibility", syncVisibility);
  }, []);
  function toggle() {
    const next = !visible;
    setVisible(next);
    window.dispatchEvent(new CustomEvent("nexora-balance-visibility", { detail: next }));
  }
  return <span className={`nexora-balance-visibility ${className}`}>
    <strong>{visible ? value : "••••••••"}</strong>
    <button type="button" onClick={toggle} aria-label={visible ? "Hide balance" : "Show balance"} title={visible ? "Hide balance" : "Show balance"}>
      {visible ? <Eye size={17}/> : <EyeOff size={17}/>}
    </button>
  </span>;
}
