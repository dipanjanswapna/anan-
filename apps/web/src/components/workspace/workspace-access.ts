import type { WorkspaceApp } from "./workspace-shell";

/**
 * Which session roles may see each workspace shell. This mirrors the server
 * rules (AdminAccessService: ADMIN/STAFF; seller routes: an approved SELLER,
 * and the session endpoint already refuses a SELLER whose profile is not
 * APPROVED). The server stays authoritative for data; this only stops a
 * signed-in customer/seller from seeing the admin console shell (and a
 * customer/admin from seeing the seller shell).
 */
const allowedRoles: Record<WorkspaceApp, readonly string[]> = {
  admin: ["ADMIN", "STAFF"],
  seller: ["SELLER"],
};

export function canAccessWorkspace(app: WorkspaceApp, role: string | null | undefined): boolean {
  if (!role) return false;
  return allowedRoles[app].includes(role);
}
