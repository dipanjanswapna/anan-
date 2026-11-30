import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";

export default function AdminConsoleLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell app="admin">{children}</WorkspaceShell>;
}
