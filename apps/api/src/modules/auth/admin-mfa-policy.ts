import { ADMIN_PERMISSIONS, permissionAliases, type AdminPermissionName } from "./admin-permissions";

export interface AdminMfaPolicyInput {
  role?: string | null;
  isSuperAdmin?: boolean | null;
  /** Permission strings from AdminPermission rows. */
  permissions?: readonly string[] | null;
}

export interface AdminMfaPolicy {
  /** True when the account may never turn 2FA off or sign in without it. */
  mandatory: boolean;
  /** Human-readable policy tier shown in the admin security settings. */
  roleLabel: string;
  /** Why this account is mandatory or optional. */
  reason: string;
  canDisable: boolean;
}

const MANDATORY_GROUPS: ReadonlyArray<{ permission: AdminPermissionName; label: string; reason: string }> = [
  {
    permission: ADMIN_PERMISSIONS.FINANCE_MANAGE,
    label: "Finance Admin",
    reason: "Finance access can move money and requires mandatory two-factor authentication.",
  },
  {
    permission: ADMIN_PERMISSIONS.PAYMENTS_MANAGE,
    label: "Finance Admin",
    reason: "Payment and refund access requires mandatory two-factor authentication.",
  },
  {
    permission: ADMIN_PERMISSIONS.STAFF_MANAGE,
    label: "Security Admin",
    reason: "Admin account management requires mandatory two-factor authentication.",
  },
  {
    permission: ADMIN_PERMISSIONS.SESSIONS_MANAGE,
    label: "Security Admin",
    reason: "Session and security management requires mandatory two-factor authentication.",
  },
  {
    permission: ADMIN_PERMISSIONS.PLATFORM_MANAGE,
    label: "Security Admin",
    reason: "Platform-wide security settings require mandatory two-factor authentication.",
  },
];

const MANDATORY: AdminMfaPolicy = {
  mandatory: true,
  roleLabel: "Super Admin",
  reason: "Super Admin accounts must always keep two-factor authentication on. A safe recovery procedure is required to change this.",
  canDisable: false,
};

/**
 * Decide the two-factor policy for an admin/staff account.
 *
 * - Super Admin: always mandatory.
 * - Full-access ADMIN: always mandatory (the ADMIN role passes every permission,
 *   so it can act as Main Admin, Finance Admin and Security Admin).
 * - STAFF with finance/payment, staff/session or platform management rows:
 *   mandatory (Finance Admin / Security Admin).
 * - Other STAFF (moderator, support, catalog/content/social/membership): optional;
 *   they may turn 2FA on or off from Security Settings.
 */
export function adminMfaPolicy(input: AdminMfaPolicyInput): AdminMfaPolicy {
  const role = input.role ?? "";
  if (role !== "ADMIN" && role !== "STAFF") {
    return {
      mandatory: false,
      roleLabel: "Non-admin",
      reason: "This policy applies to admin accounts only.",
      canDisable: true,
    };
  }
  if (input.isSuperAdmin) return MANDATORY;
  if (role === "ADMIN") {
    return {
      mandatory: true,
      roleLabel: "Main Admin",
      reason: "Full-access Admin accounts can manage staff, finance and platform settings, so they must keep two-factor authentication on.",
      canDisable: false,
    };
  }
  const permissions = input.permissions ?? [];
  for (const group of MANDATORY_GROUPS) {
    const aliases = permissionAliases(group.permission);
    if (permissions.some((permission) => aliases.includes(permission))) {
      return { mandatory: true, roleLabel: group.label, reason: group.reason, canDisable: false };
    }
  }
  return {
    mandatory: false,
    roleLabel: "General Admin",
    reason: "General Admin and Support accounts may turn two-factor authentication on or off. Turning it off still needs your password (or current code for Google-only accounts) and a current code.",
    canDisable: true,
  };
}
