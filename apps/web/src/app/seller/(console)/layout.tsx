import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";

export default function SellerConsoleLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell app="seller">{children}</WorkspaceShell>;
}
