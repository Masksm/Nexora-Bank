import type { ReactNode } from "react";
import AdminActionLoading from "../admin/admin-action-loading";
import "../admin/admin.css";

export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AdminActionLoading />
      {children}
    </>
  );
}
