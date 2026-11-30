"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function BalanceVisibility({ value, className = "" }: { value: string; className?: string }) {
  const [visible, setVisible] = useState(true);
  return <span className={`nexora-balance-visibility ${className}`}>
    <strong>{visible ? value : "••••••••"}</strong>
    <button type="button" onClick={() => setVisible(current => !current)} aria-label={visible ? "Hide balance" : "Show balance"} title={visible ? "Hide balance" : "Show balance"}>
      {visible ? <Eye size={17}/> : <EyeOff size={17}/>}
    </button>
  </span>;
}
