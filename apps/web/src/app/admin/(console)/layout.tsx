import type { Metadata } from "next";
import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";

export const metadata: Metadata = { title: "ANAN Admin", robots: { index: false, follow: false } };

export default function AdminConsoleLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell app="admin">{children}</WorkspaceShell>;
}
