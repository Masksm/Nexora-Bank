"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  pendingText?: string;
  className?: string;
};

export function PendingSubmitButton({
  children,
  pendingText = "Working…",
  className = "auth-submit",
}: Props) {
  const { pending } = useFormStatus();

  return (
    <button className={className} type="submit" disabled={pending} aria-disabled={pending}>
      {pending && <span aria-hidden="true" className="nexora-submit-spinner" />}
      <span>{pending ? pendingText : children}</span>
    </button>
  );
}
