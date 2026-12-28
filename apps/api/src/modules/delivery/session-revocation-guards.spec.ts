process.env.COURIER_CREDENTIAL_SECRET = process.env.COURIER_CREDENTIAL_SECRET || "test-secret-for-delivery-guards-0123456789";

import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { DeliveryService } from "./delivery.service";
import { SellerCouriersService } from "./seller-couriers.service";
import { encryptCredentials } from "./seller-courier-crypto";
import { SteadfastAccountsService } from "./steadfast/steadfast-accounts.service";

/**
 * Batch-4 (KI-116): delivery writes re-check the actor session inside the
 * writing transaction. Each representative route below passes its upfront
 * check, then the revoke lands, so the in-transaction guard must refuse
 * before any write mock (or external provider call) is touched. Allowed
 * paths prove the same routes still write with a live session.
 *
 * There is no customer write route in delivery (buyer tracking is
 * read-only); the rider assignment write is the lockSessionForWrite path.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function revokedTx<T extends Record<string, unknown>>(extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) },
    ...extra,
  };
}

function liveAdminTx<T extends Record<string, unknown>>(extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "admin-1",
        user: {
          id: "admin-1",
          role: "ADMIN",
          isSuperAdmin: false,
          adminPermissions: [{ permission: "platform:manage" }],
        },
      })),
      findMany: jest.fn(async () => [{ id: "session-1" }]),
    },
    ...extra,
  };
}

function liveSellerTx<T extends Record<string, unknown>>(extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId: "seller-user-1",
        user: { sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: new Date() } },
      })),
      findMany: jest.fn(async () => [{ id: "session-1" }]),
    },
    ...extra,
  };
}

function txRunner(tx: unknown) {
  return jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx));
}

function deliveryService(prisma: unknown, access?: unknown, client?: unknown) {
  return new DeliveryService(
    prisma as never,
    (client ?? {}) as never,
    {} as never,
    { shipmentCredentials: jest.fn(async () => undefined) } as never,
    {} as never,
    {} as never,
    undefined as never,
    undefined as never,
    undefined,
    undefined,
    undefined,
    access as never,
    undefined,
  );
}

const adminAccess = {
  require: jest.fn(async () => ({
    id: "admin-1",
    role: "ADMIN",
    isSuperAdmin: false,
    permissions: ["platform:manage"],
    sessionId: "session-1",
  })),
};

const rateRow = {
  id: "rate-1",
  division: "DHAKA",
  feePaisa: 6000n,
  freeAboveSubtotalPaisa: null,
  weightFeePerStepPaisa: 0n,
  minDays: 1,
  maxDays: 2,
  active: true,
};

describe("admin delivery writes refuse a session revoked after the upfront check", () => {
  it("updateRate writes nothing when the admin session was revoked", async () => {
    const tx = revokedTx({
      deliveryRate: { update: jest.fn(async () => rateRow) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      deliveryRate: { findFirst: jest.fn(async () => rateRow) },
    };
    const service = deliveryService(prisma, adminAccess);
    await expect(service.updateRate(TOKEN, "DHAKA", { feePaisa: "7000" } as never)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.deliveryRate.update).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("updateRate still writes with a live permitted session", async () => {
    const tx = liveAdminTx({
      deliveryRate: { update: jest.fn(async () => ({ ...rateRow, feePaisa: 7000n })) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      deliveryRate: { findFirst: jest.fn(async () => rateRow) },
    };
    const service = deliveryService(prisma, adminAccess);
    const result = await service.updateRate(TOKEN, "DHAKA", { feePaisa: "7000" } as never);
    expect(result.rate.feePaisa).toBe("7000");
    expect(tx.deliveryRate.update).toHaveBeenCalledTimes(1);
    expect(tx.adminAuditLog.create).toHaveBeenCalledTimes(1);
  });

  it("updateRate refuses when PLATFORM_MANAGE was removed after the upfront check", async () => {
    const tx = liveAdminTx({
      deliveryRate: { update: jest.fn(async () => rateRow) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    (tx.customerSession.findFirst as jest.Mock).mockResolvedValue({
      id: "session-1",
      userId: "staff-1",
      user: { id: "staff-1", role: "STAFF", isSuperAdmin: false, adminPermissions: [] },
    });
    const prisma = {
      $transaction: txRunner(tx),
      deliveryRate: { findFirst: jest.fn(async () => rateRow) },
    };
    const service = deliveryService(prisma, adminAccess);
    await expect(service.updateRate(TOKEN, "DHAKA", { feePaisa: "7000" } as never)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.deliveryRate.update).not.toHaveBeenCalled();
  });

  it("central account test never calls the provider for a revoked session", async () => {
    const encrypted = encryptCredentials({ STEADFAST_API_KEY: "k", STEADFAST_API_SECRET: "s" });
    const tx = revokedTx({
      courierAccount: { update: jest.fn(async () => ({})) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
      courierApiHealthLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      courierAccount: {
        findFirst: jest.fn(async () => ({
          id: "acc-1",
          provider: "STEADFAST",
          name: "ANAN Steadfast",
          isCentral: true,
          isActive: true,
          isDefault: false,
          credentialsEncrypted: encrypted.encrypted,
          encryptedFields: encrypted.fields.join(","),
          lastTestedAt: null,
          lastTestError: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
        update: jest.fn(async () => ({})),
      },
    };
    const http = { ping: jest.fn(), balance: jest.fn() };
    const service = new SteadfastAccountsService(prisma as never, http as never);
    await expect(
      service.test({ userId: "admin-1", sessionId: "session-1" }, "acc-1"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(http.ping).not.toHaveBeenCalled();
    expect(http.balance).not.toHaveBeenCalled();
  });
});

describe("seller delivery writes refuse a session revoked after the upfront check", () => {
  const sellerSessionUpfront = {
    findFirst: jest.fn(async () => ({
      id: "session-1",
      userId: "seller-user-1",
      user: { sellerProfile: { id: "seller-1", storeName: "Shop" } },
    })),
    updateMany: jest.fn(async () => ({ count: 1 })),
  };

  it("createSellerFreeRule writes nothing when the seller session was revoked", async () => {
    const tx = revokedTx({ deliveryFreeRule: { create: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: sellerSessionUpfront,
      product: { count: jest.fn(async () => 0) },
    };
    const service = deliveryService(prisma);
    await expect(
      service.createSellerFreeRule(TOKEN, { name: "Offer", kind: "PRODUCT", targets: [] } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.deliveryFreeRule.create).not.toHaveBeenCalled();
  });

  it("createPickup writes nothing when revoked, and writes when live", async () => {
    const seller = { id: "seller-1", storeName: "Shop", sessionId: "session-1" };
    const pickupRow = {
      id: "pickup-1",
      sellerId: "seller-1",
      label: "",
      contactName: null,
      phone: null,
      addressLine: "House 1",
      area: null,
      upazila: null,
      district: null,
      division: null,
      postalCode: null,
      isDefault: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const revoked = revokedTx({
      sellerPickupAddress: {
        updateMany: jest.fn(async () => ({ count: 0 })),
        count: jest.fn(async () => 0),
        create: jest.fn(async () => pickupRow),
      },
      pickupAddressAudit: { create: jest.fn(async () => ({})) },
    });
    const revokedService = new SellerCouriersService(
      { $transaction: txRunner(revoked) } as never,
      {} as never,
      {} as never,
    );
    await expect(revokedService.createPickup(seller, { addressLine: "House 1" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(revoked.sellerPickupAddress.create).not.toHaveBeenCalled();

    const live = liveSellerTx({
      sellerPickupAddress: {
        updateMany: jest.fn(async () => ({ count: 0 })),
        count: jest.fn(async () => 0),
        create: jest.fn(async () => pickupRow),
      },
      pickupAddressAudit: { create: jest.fn(async () => ({})) },
    });
    const liveService = new SellerCouriersService({ $transaction: txRunner(live) } as never, {} as never, {} as never);
    const result = await liveService.createPickup(seller, { addressLine: "House 1" });
    expect(result.pickup.id).toBe("pickup-1");
    expect(live.sellerPickupAddress.create).toHaveBeenCalledTimes(1);
  });

  it("cancelBooking never calls the courier for a revoked session", async () => {
    const tx = revokedTx({ courierShipment: { update: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: sellerSessionUpfront,
      courierShipment: {
        findFirst: jest.fn(async () => ({
          id: "shipment-1",
          provider: "PATHAO",
          status: "IN_TRANSIT",
          cancelledAt: null,
          consignmentId: "C1",
          trackingNumber: "T1",
          merchantOrderId: "ANAN-1",
          sellerOrder: { orderId: "order-1" },
        })),
      },
    };
    const client = { cancel: jest.fn(async () => undefined) };
    const service = deliveryService(prisma, undefined, client);
    await expect(service.cancelBooking(TOKEN, "seller-order-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(client.cancel).not.toHaveBeenCalled();
    expect(tx.courierShipment.update).not.toHaveBeenCalled();
  });
});

describe("rider delivery writes refuse a session revoked after the upfront check", () => {
  const riderSessionUpfront = {
    findFirst: jest.fn(async () => ({
      id: "session-1",
      userId: "rider-user-1",
      user: {
        riderProfile: {
          id: "rider-1",
          name: "Rider",
          phone: "01700000003",
          status: "ON_DELIVERY",
          vehicleType: "Motorbike",
          vehicleNumber: null,
          coverageArea: null,
        },
      },
    })),
    updateMany: jest.fn(async () => ({ count: 1 })),
  };

  it("updateRiderAssignment writes nothing when the rider session was revoked", async () => {
    const tx = revokedTx({
      rider: { findFirst: jest.fn(async () => ({ id: "rider-1" })), update: jest.fn(async () => ({})) },
      deliveryAssignment: {
        findFirst: jest.fn(async () => ({})),
        update: jest.fn(async () => ({})),
        count: jest.fn(async () => 0),
      },
    });
    const prisma = { $transaction: txRunner(tx), customerSession: riderSessionUpfront };
    const service = deliveryService(prisma);
    await expect(service.updateRiderAssignment(TOKEN, "assignment-1", "PICKED_UP")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.deliveryAssignment.update).not.toHaveBeenCalled();
    expect(tx.rider.update).not.toHaveBeenCalled();
  });

  it("updateRiderAssignment still writes with a live rider session", async () => {
    const assignment = {
      id: "assignment-1",
      sellerOrderId: "seller-order-1",
      riderId: "rider-1",
      status: "ASSIGNED",
      note: null,
      pickedUpAt: null,
      outForDeliveryAt: null,
      deliveredAt: null,
      failedAt: null,
      cancelledAt: null,
      failureReason: null,
      codCollectedPaisa: null,
      codReceivedAt: null,
      deliveryProofNote: null,
      deliveryProofAt: null,
      attemptNumber: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      rider: { name: "Rider", phone: "01700000003" },
      sellerOrder: {
        id: "seller-order-1",
        orderId: "order-1",
        subtotalPaisa: 10000n,
        status: "PROCESSING",
        sellerId: "seller-1",
        deliveryFeePaisa: 6000n,
        platformFundedDiscountPaisa: 0n,
        order: { totalPaisa: 16000n, codDuePaisa: null, paymentMethod: "PREPAID", subtotalPaisa: 10000n, deliveryFeePaisa: 6000n, discountPaisa: 0n },
      },
    };
    const tx = {
      $executeRaw: jest.fn(async () => [{ locked: true }]),
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "rider-user-1" })),
        findMany: jest.fn(async () => [{ id: "session-1" }]),
      },
      rider: { findFirst: jest.fn(async () => ({ id: "rider-1" })), update: jest.fn(async () => ({})) },
      deliveryAssignment: {
        findFirst: jest.fn(async () => assignment),
        update: jest.fn(async () => ({ ...assignment, status: "PICKED_UP", pickedUpAt: new Date() })),
        count: jest.fn(async () => 1),
      },
      sellerOrder: {
        updateMany: jest.fn(async () => ({ count: 1 })),
        findMany: jest.fn(async () => [{ status: "SHIPPED" }]),
      },
      orderEvent: { create: jest.fn(async () => ({})) },
      order: { findUnique: jest.fn(async () => ({ paymentMethod: "PREPAID" })), update: jest.fn(async () => ({})) },
    };
    const prisma = { $transaction: txRunner(tx), customerSession: riderSessionUpfront };
    const service = deliveryService(prisma);
    const result = await service.updateRiderAssignment(TOKEN, "assignment-1", "PICKED_UP");
    expect(result.assignment.status).toBe("PICKED_UP");
    expect(tx.deliveryAssignment.update).toHaveBeenCalledTimes(1);
  });
});
