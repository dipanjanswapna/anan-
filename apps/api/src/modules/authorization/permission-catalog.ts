export const SELLER_PERMISSIONS = [
  "dashboard.view",
  "products.view",
  "products.create",
  "products.update",
  "products.delete",
  "products.publish",
  "products.archive",
  "inventory.view",
  "inventory.update",
  "inventory.adjust",
  "orders.view",
  "orders.process",
  "orders.update_status",
  "orders.cancel",
  "support.view",
  "support.reply",
  "store.view",
  "store.update",
  "store.settings.update",
  "analytics.view",
  "analytics.export",
  "finance.view",
  "finance.transactions.view",
  "finance.commission.view",
  "payout.view",
  "payout.request",
  "payout.account.update",
  "team.view",
  "team.invite",
  "team.update_role",
  "team.update_permissions",
  "team.remove",
  "security.view",
  "security.sessions.revoke",
  "security.settings.update",
  "promotions.view",
  "promotions.create",
  "promotions.update",
  "promotions.delete",
] as const;

export type SellerPermission = (typeof SELLER_PERMISSIONS)[number];

export const SELLER_ROLES = [
  "SELLER_OWNER",
  "SELLER_MANAGER",
  "PRODUCT_MANAGER",
  "ORDER_MANAGER",
  "SUPPORT_STAFF",
  "FINANCE_VIEWER",
  "FINANCE_MANAGER",
] as const;

export type SellerRole = (typeof SELLER_ROLES)[number];

// Default role -> permission mapping. Owner gets everything.
export const DEFAULT_ROLE_PERMISSIONS: Record<SellerRole, SellerPermission[]> = {
  SELLER_OWNER: [...SELLER_PERMISSIONS],
  SELLER_MANAGER: [
    "dashboard.view",
    "products.view",
    "products.create",
    "products.update",
    "products.delete",
    "products.publish",
    "products.archive",
    "inventory.view",
    "inventory.update",
    "inventory.adjust",
    "orders.view",
    "orders.process",
    "orders.update_status",
    "orders.cancel",
    "support.view",
    "support.reply",
    "store.view",
    "store.update",
    "store.settings.update",
    "analytics.view",
    "finance.view",
    "finance.transactions.view",
    "finance.commission.view",
    "payout.view",
    "team.view",
  ],
  PRODUCT_MANAGER: [
    "dashboard.view",
    "products.view",
    "products.create",
    "products.update",
    "products.publish",
    "products.archive",
    "inventory.view",
    "inventory.update",
    "inventory.adjust",
  ],
  ORDER_MANAGER: [
    "dashboard.view",
    "orders.view",
    "orders.process",
    "orders.update_status",
    "orders.cancel",
    "support.view",
    "support.reply",
  ],
  SUPPORT_STAFF: [
    "dashboard.view",
    "support.view",
    "support.reply",
    "orders.view",
  ],
  FINANCE_VIEWER: [
    "dashboard.view",
    "finance.view",
    "finance.transactions.view",
    "finance.commission.view",
    "payout.view",
  ],
  FINANCE_MANAGER: [
    "dashboard.view",
    "finance.view",
    "finance.transactions.view",
    "finance.commission.view",
    "payout.view",
    "payout.request",
  ],
};

export function isSellerPermission(value: string): value is SellerPermission {
  return (SELLER_PERMISSIONS as readonly string[]).includes(value);
}

export function permissionsForRole(role: SellerRole): SellerPermission[] {
  return DEFAULT_ROLE_PERMISSIONS[role] ?? [];
}