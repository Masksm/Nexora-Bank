import type { ReactNode } from "react";
import AdminActionLoading from "./admin-action-loading";
import "./admin.css";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AdminActionLoading />
      {children}
    </>
  );
}
