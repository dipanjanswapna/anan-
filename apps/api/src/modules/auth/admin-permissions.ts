/**
 * Staff permission policy for the Admin console — the single RBAC registry.
 *
 * `User.role` says whether an account may open the console at all (ADMIN or
 * STAFF). This policy says what an account may do inside it. Enforcement is
 * centralised in `AdminAccessService` (admin-access.service.ts): every admin
 * service resolves its actor there instead of re-implementing the session +
 * permission lookup. The rules (unchanged from the per-service checks this
 * replaced, so existing accounts keep exactly the access they had):
 *
 * - An ADMIN account has full console access. The founder/demo ADMIN is
 *   seeded with no `AdminPermission` rows, so requiring rows from ADMIN
 *   would lock the owner out of every admin service.
 * - A STAFF account needs an explicit `AdminPermission` row for the
 *   permission (canonical name or legacy alias). No row means no permission.
 * - A super admin (`isSuperAdmin`) always passes — a STAFF super admin needs
 *   no rows either.
 * - Non-admin roles (CUSTOMER, SELLER) are always refused, rows or not.
 *
 * Canonical names are the coarse `area:manage` values. Fine-grained legacy
 * strings ("PRODUCT_REVIEW", "CMS_PUBLISH", "PLATFORM_WRITE", …) remain in
 * `LEGACY_PERMISSION_ALIASES` so rows already granted in the database keep
 * working; new grants should use the canonical names.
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
  /** Platform readiness, policies, delivery settings, Meta Ads, outbox. */
  PLATFORM_MANAGE: "platform:manage",
  /** Product review, categories, orders, returns, chat/review moderation. */
  CATALOG_MANAGE: "catalog:manage",
  /** CMS content and promotions. */
  CONTENT_MANAGE: "content:manage",
  /** Digital commerce products, orders and delivery management. */
  DIGITAL_MANAGE: "digital:manage",
  /** Social studio moderation queue. */
  SOCIAL_MODERATION: "social:moderation",
  /** Membership / customer-retention reporting. */
  MEMBERSHIP_VIEW: "membership:view",
} as const;

export type AdminPermissionName = (typeof ADMIN_PERMISSIONS)[keyof typeof ADMIN_PERMISSIONS];

/**
 * Legacy permission strings already granted in databases, mapped to the
 * canonical permission they satisfy. A row with the legacy string keeps
 * working; granting rows should use the canonical name.
 */
export const LEGACY_PERMISSION_ALIASES: Readonly<Record<string, AdminPermissionName>> = {
  PAYMENTS_REVIEW: ADMIN_PERMISSIONS.PAYMENTS_MANAGE,
  PLATFORM_WRITE: ADMIN_PERMISSIONS.PLATFORM_MANAGE,
  PRODUCT_REVIEW: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  PRODUCT_MEDIA_REVIEW: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  CATALOG_MANAGE: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  RETURNS_REVIEW: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  CHAT_MODERATION: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  DIGITAL_MANAGE: ADMIN_PERMISSIONS.DIGITAL_MANAGE,
  SOCIAL_MODERATION: ADMIN_PERMISSIONS.SOCIAL_MODERATION,
  CMS_MANAGE: ADMIN_PERMISSIONS.CONTENT_MANAGE,
  CMS_REVIEW: ADMIN_PERMISSIONS.CONTENT_MANAGE,
  CMS_PUBLISH: ADMIN_PERMISSIONS.CONTENT_MANAGE,
  SELLER_APPLICATIONS_REVIEW: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  STORE_MANAGE: ADMIN_PERMISSIONS.CATALOG_MANAGE,
  OUTBOX_MANAGE: ADMIN_PERMISSIONS.PLATFORM_MANAGE,
  CUSTOMER_RETENTION_VIEW: ADMIN_PERMISSIONS.MEMBERSHIP_VIEW,
};

/** Every string that satisfies a canonical permission (canonical + aliases). */
export function permissionAliases(permission: AdminPermissionName): string[] {
  const aliases: string[] = [permission];
  for (const [legacy, canonical] of Object.entries(LEGACY_PERMISSION_ALIASES)) {
    if (canonical === permission) aliases.push(legacy);
  }
  return aliases;
}

export type AdminActor = {
  id: string;
  role: string;
  isSuperAdmin: boolean;
  /** Permission strings loaded from AdminPermission rows (empty for super admins). */
  permissions: readonly string[];
};

/** True when the actor may act: ADMIN or super admin always, STAFF with the row. */
export function hasAdminPermission(actor: AdminActor, permission: AdminPermissionName): boolean {
  if (actor.role !== "ADMIN" && actor.role !== "STAFF") return false;
  if (actor.isSuperAdmin || actor.role === "ADMIN") return true;
  return permissionAliases(permission).some((name) => actor.permissions.includes(name));
}
