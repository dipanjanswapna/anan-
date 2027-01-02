/**
 * Shop staff roles (owner spec). Presets:
 * ম্যানেজার MANAGER (all except payout/bank/shop delete/owner transfer),
 * অর্ডার কর্মী ORDER, পণ্য কর্মী PRODUCT, চ্যাট কর্মী CHAT,
 * হিসাব কর্মী FINANCE (finance view only), CUSTOM per-module toggles.
 * Hard limits for every staff member: no payout/bank/bKash change, no
 * ownership transfer, no commission change, no other shops, no delivery
 * credentials, no coupon budget above owner limit. Owner-only: invite/
 * remove staff, payout, shop delete/transfer.
 */
export type StaffModule = "orders" | "products" | "chat" | "finance" | "coupons" | "shop";
export type PermissionSet = Partial<Record<StaffModule, { view?: boolean; edit?: boolean }>>;
export const ROLE_PRESETS: Record<string, { labelBn: string; labelEn: string; permissions: PermissionSet }> = {
  MANAGER: { labelBn: "ম্যানেজার", labelEn: "Manager", permissions: { orders: { view: true, edit: true }, products: { view: true, edit: true }, chat: { view: true, edit: true }, finance: { view: true }, coupons: { view: true, edit: true }, shop: { view: true, edit: true } } },
  ORDER: { labelBn: "অর্ডার কর্মী", labelEn: "Order staff", permissions: { orders: { view: true, edit: true }, chat: { view: true } } },
  PRODUCT: { labelBn: "পণ্য কর্মী", labelEn: "Product staff", permissions: { products: { view: true, edit: true } } },
  CHAT: { labelBn: "চ্যাট কর্মী", labelEn: "Chat staff", permissions: { chat: { view: true, edit: true }, orders: { view: true } } },
  FINANCE: { labelBn: "হিসাব কর্মী", labelEn: "Accounts staff", permissions: { finance: { view: true } } },
  CUSTOM: { labelBn: "কাস্টম", labelEn: "Custom", permissions: {} },
};
export const OWNER_ONLY_ACTIONS = ["payout", "bank-change", "shop-delete", "owner-transfer", "commission", "delivery-credentials", "staff-invite", "staff-remove"] as const;
export function permissionsFor(rolePreset: string, custom?: PermissionSet | null): PermissionSet {
  if (rolePreset === "CUSTOM") return custom ?? {};
  return ROLE_PRESETS[rolePreset]?.permissions ?? {};
}
export function staffCan(input: { isOwner: boolean; rolePreset?: string; permissionSet?: PermissionSet | null; status?: string;
    staffRolePreset?: string; staffPermissionSet?: PermissionSet | null; staffStatus?: string },
  module: StaffModule, action: "view" | "edit"): boolean {
  if (input.isOwner) return true;
  const status = input.status ?? input.staffStatus;
  if (status && status !== "ACTIVE") return false;
  const perms = permissionsFor(input.rolePreset ?? input.staffRolePreset ?? "ORDER",
    input.permissionSet ?? input.staffPermissionSet);
  return Boolean(perms[module]?.[action]);
}
export function staffCanDoOwnerAction(isOwner: boolean, _action: string): boolean { return isOwner; }
export function vacationActive(shop: { vacationMode: boolean; vacationStartsAt: Date | null; vacationEndsAt: Date | null }, now = new Date()): boolean {
  if (!shop.vacationMode) return false;
  if (shop.vacationStartsAt && shop.vacationStartsAt > now) return false;
  if (shop.vacationEndsAt && shop.vacationEndsAt <= now) return false; // auto-reopen
  return true;
}
