import type { ReactNode } from "react";
import { CustomerAppShell } from "@/components/customer-app-shell";
import "./customer-shell.css";

export default function CustomerDashboardLayout({ children }: { children: ReactNode }) {
  return <CustomerAppShell>{children}</CustomerAppShell>;
}
