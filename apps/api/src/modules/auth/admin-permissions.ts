/**
 * Staff permission policy for the Admin console.
 *
 * `User.role` says whether an account may open the console at all (ADMIN or
 * STAFF, checked by every admin service). This policy says what a staff
 * account may do inside it:
 *
 * - A super admin (`isSuperAdmin`) has every permission; no row is needed.
 * - Any other ADMIN or STAFF account needs an explicit `AdminPermission`
 *   row per permission. No row means no permission — the safe default.
 * - The founder/demo ADMIN accounts and the permissions already granted in
 *   the database are unaffected: existing rows keep working, and an account
 *   with rows but not the requested one is refused.
 *
 * The string values are the `AdminPermission.permission` column values, so
 * granting access is a row insert by a super admin, never a code change.
 */
export const ADMIN_PERMISSIONS = {
  /** Create, promote, deactivate admin/staff accounts. */
  STAFF_MANAGE: "staff:manage",
  /** Read and revoke admin console sessions. */
  SESSIONS_MANAGE: "sessions:manage",
  /** Payment settings, review and money movement. */
  PAYMENTS_MANAGE: "payments:manage",
  /** Commission, settlements and money split. */
  FINANCE_MANAGE: "finance:manage",
  /** Platform readiness, policies and Meta Ads. */
  PLATFORM_MANAGE: "platform:manage",
  /** Product review, categories, orders, returns, chat/review moderation. */
  CATALOG_MANAGE: "catalog:manage",
  /** CMS content and promotions. */
  CONTENT_MANAGE: "content:manage",
} as const;

export type AdminPermissionName = (typeof ADMIN_PERMISSIONS)[keyof typeof ADMIN_PERMISSIONS];

export type AdminActor = {
  id: string;
  role: string;
  isSuperAdmin: boolean;
  /** Permission strings loaded from AdminPermission rows (empty for super admins). */
  permissions: readonly string[];
};

/** True when the actor may act: super admins always, others with the row. */
export function hasAdminPermission(actor: AdminActor, permission: AdminPermissionName): boolean {
  if (actor.role !== "ADMIN" && actor.role !== "STAFF") return false;
  if (actor.isSuperAdmin) return true;
  return actor.permissions.includes(permission);
}
