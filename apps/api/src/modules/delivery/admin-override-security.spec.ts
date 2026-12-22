/**
 * Admin shipment override: allowed and refused paths.
 *
 * Uses the real AdminAccessService so the token → session → permission chain
 * is exercised, not mocked. The refused paths prove that no session, a
 * customer/seller session, and a STAFF account without PLATFORM_MANAGE all
 * stop before any shipment write.
 */
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { DeliveryService } from "./delivery.service";

const token = (c: string) => `Bearer ${"t".repeat(40)}${c}`;
const hash = (raw: string) => createHash("sha256").update(raw).digest("hex");

const customerToken = token("c");
const staffToken = token("s");
const staffWithPermissionToken = token("p");
const adminToken = token("a");

const sessions = [
  { id: "sess-customer", tokenHash: hash(customerToken.slice(7)), role: "CUSTOMER", permissions: [] },
  { id: "sess-staff", tokenHash: hash(staffToken.slice(7)), role: "STAFF", permissions: [] },
  { id: "sess-staff-permitted", tokenHash: hash(staffWithPermissionToken.slice(7)), role: "STAFF", permissions: [ADMIN_PERMISSIONS.PLATFORM_MANAGE] },
  { id: "sess-admin", tokenHash: hash(adminToken.slice(7)), role: "ADMIN", permissions: [] },
];

function harness(foundSellerOrder: Record<string, unknown> | null = null) {
  const tx = {
    sellerOrder: {
      findUnique: jest.fn(async () => foundSellerOrder),
    },
    courierShipment: {
      findUnique: jest.fn(async () => null),
    },
  };
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async ({ where }: { where: Record<string, any> }) => {
        const row = sessions.find((s) => s.tokenHash === where.tokenHash && where.revokedAt === null);
        if (!row) return null;
        const roleFilter = where.user?.role;
        if (typeof roleFilter === "object" && Array.isArray(roleFilter.in)) {
          if (!roleFilter.in.includes(row.role)) return null;
          return {
            id: row.id,
            user: {
              id: `user-${row.role}`,
              role: row.role,
              isSuperAdmin: false,
              adminPermissions: row.permissions.map((permission) => ({ permission })),
            },
          };
        }
        return { user: { role: row.role } };
      }),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $transaction: jest.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx)),
  };
  const access = new AdminAccessService(prisma as unknown as ConstructorParameters<typeof AdminAccessService>[0]);
  const service = new DeliveryService(
    prisma as unknown as ConstructorParameters<typeof DeliveryService>[0],
    {} as unknown as ConstructorParameters<typeof DeliveryService>[1],
    {} as unknown as ConstructorParameters<typeof DeliveryService>[2],
    {} as unknown as ConstructorParameters<typeof DeliveryService>[3],
    undefined,
    undefined,
    access,
  );
  return { service, prisma, tx };
}

const validInput = { sellerOrderId: "so1", status: "DELIVERED" as const, reason: "Courier confirmed by phone." };

describe("Admin shipment override security", () => {
  it("refuses a request with no session token", async () => {
    const { service, tx } = harness();
    await expect(service.adminOverrideShipmentStatus(undefined, validInput)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.sellerOrder.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a malformed session token", async () => {
    const { service } = harness();
    await expect(service.adminOverrideShipmentStatus("Bearer short", validInput)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("refuses a signed-in customer session", async () => {
    const { service, tx } = harness();
    await expect(service.adminOverrideShipmentStatus(customerToken, validInput)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.sellerOrder.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a STAFF account without PLATFORM_MANAGE", async () => {
    const { service, tx } = harness();
    await expect(service.adminOverrideShipmentStatus(staffToken, validInput)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.sellerOrder.findUnique).not.toHaveBeenCalled();
  });

  it("allows a STAFF account with PLATFORM_MANAGE but still requires a reason and an existing shipment", async () => {
    const { service, tx } = harness();
    await expect(
      service.adminOverrideShipmentStatus(staffWithPermissionToken, { ...validInput, reason: "no" }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.sellerOrder.findUnique).not.toHaveBeenCalled();

    await expect(service.adminOverrideShipmentStatus(staffWithPermissionToken, validInput)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.sellerOrder.findUnique).toHaveBeenCalledWith({ where: { id: "so1" }, select: { id: true, orderId: true, subtotalPaisa: true } });
  });

  it("allows an ADMIN account to reach the shipment lookup", async () => {
    const { service, prisma } = harness({ id: "so1", orderId: "o1", subtotalPaisa: 1000n });
    await expect(service.adminOverrideShipmentStatus(adminToken, validInput)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});
