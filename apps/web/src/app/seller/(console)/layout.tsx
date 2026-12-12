import type { Metadata } from "next";
import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";

export const metadata: Metadata = { title: "ANAN Seller Centre", robots: { index: false, follow: false } };

export default function SellerConsoleLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell app="seller">{children}</WorkspaceShell>;
}
