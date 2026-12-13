import {
  ADMIN_PERMISSIONS,
  hasAdminPermission,
  type AdminActor,
} from "./admin-permissions";

const superAdmin: AdminActor = { id: "sa", role: "ADMIN", isSuperAdmin: true, permissions: [] };
const plainAdmin: AdminActor = { id: "a", role: "ADMIN", isSuperAdmin: false, permissions: [] };
const staffWithPayments: AdminActor = {
  id: "s",
  role: "STAFF",
  isSuperAdmin: false,
  permissions: [ADMIN_PERMISSIONS.PAYMENTS_MANAGE],
};
const customer: AdminActor = { id: "c", role: "CUSTOMER", isSuperAdmin: false, permissions: [] };

describe("hasAdminPermission", () => {
  it("lets a super admin do everything without any row", () => {
    expect(hasAdminPermission(superAdmin, ADMIN_PERMISSIONS.STAFF_MANAGE)).toBe(true);
    expect(hasAdminPermission(superAdmin, ADMIN_PERMISSIONS.FINANCE_MANAGE)).toBe(true);
  });

  it("lets a plain ADMIN act with no permission rows (console owner)", () => {
    expect(hasAdminPermission(plainAdmin, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).toBe(true);
    expect(hasAdminPermission(plainAdmin, ADMIN_PERMISSIONS.SESSIONS_MANAGE)).toBe(true);
  });

  it("refuses STAFF with no permission rows", () => {
    const staffNoRows: AdminActor = { id: "s0", role: "STAFF", isSuperAdmin: false, permissions: [] };
    expect(hasAdminPermission(staffNoRows, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).toBe(false);
    expect(hasAdminPermission(staffNoRows, ADMIN_PERMISSIONS.SESSIONS_MANAGE)).toBe(false);
  });

  it("allows only the granted permission for staff", () => {
    expect(hasAdminPermission(staffWithPayments, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).toBe(true);
    expect(hasAdminPermission(staffWithPayments, ADMIN_PERMISSIONS.FINANCE_MANAGE)).toBe(false);
  });

  it("never lets a non-admin role act, even with a row", () => {
    const customerWithRow: AdminActor = { ...customer, permissions: [ADMIN_PERMISSIONS.PAYMENTS_MANAGE] };
    expect(hasAdminPermission(customerWithRow, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).toBe(false);
    expect(hasAdminPermission(customer, ADMIN_PERMISSIONS.CATALOG_MANAGE)).toBe(false);
  });
});
