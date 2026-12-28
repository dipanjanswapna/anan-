import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { CustomerTotpService } from "../auth/customer-totp.service";
import { PasswordAuthService } from "../auth/password-auth.service";
import { DigitalCatalogService } from "../digital/digital-catalog.service";
import { AdminFinanceService, SellerFinanceService } from "../finance/seller-finance.service";
import { MfsPaymentsService } from "../payments/mfs/mfs.service";
import { PaymentsService } from "../payments/payments.service";
import { PreOrderService } from "../preorder/preorder.service";
import { SellerOrdersService } from "../sellers/seller-orders.service";
import { CustomersService } from "./customers.service";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
  lockSessionForWrite,
} from "./customer-session";

/**
 * Batch-3 session-revocation deepening: the upfront session check is not
 * enough for money/credential writes. Each representative route below passes
 * its upfront check, then the revoke lands, so the in-transaction re-check
 * must refuse before any write mock is touched. Allowed paths are proven for
 * the helpers and for a sample of routes.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

/** Transaction client whose session row is gone (revoked after upfront check). */
function revokedTx<T extends Record<string, unknown>>(extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) },
    ...extra,
  };
}

/** Transaction client whose session row is still live. */
function liveTx<T extends Record<string, unknown>>(userId = "user-1", extra: T = {} as T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        userId,
        user: {
          id: userId,
          role: "ADMIN",
          isSuperAdmin: false,
          isActive: true,
          adminPermissions: [{ permission: ADMIN_PERMISSIONS.PAYMENTS_MANAGE }],
          sellerProfile: { id: "seller-1", status: "APPROVED", verifiedAt: new Date() },
        },
      })),
      findMany: jest.fn(async () => [{ id: "session-1" }]),
    },
    ...extra,
  };
}

function txRunner(tx: unknown) {
  return jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx));
}

const upfrontCustomerSession = {
  findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
  updateMany: jest.fn(async () => ({ count: 1 })),
};

describe("in-transaction session re-check helpers", () => {
  it("admin guard refuses when the permission row was removed after the upfront check", async () => {
    const tx = liveTx("admin-1");
    (tx.customerSession.findFirst as jest.Mock).mockResolvedValue({
      id: "session-1",
      userId: "admin-1",
      user: { id: "admin-1", role: "STAFF", isSuperAdmin: false, isActive: true, adminPermissions: [] },
    });
    await expect(
      lockAdminSessionForWrite(tx as never, "session-1", ADMIN_PERMISSIONS.PAYMENTS_MANAGE),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("admin guard refuses a revoked session and allows a permitted one", async () => {
    await expect(
      lockAdminSessionForWrite(revokedTx() as never, "session-1", ADMIN_PERMISSIONS.PAYMENTS_MANAGE),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      lockAdminSessionForWrite(liveTx("admin-1") as never, "session-1", ADMIN_PERMISSIONS.PAYMENTS_MANAGE),
    ).resolves.toMatchObject({ id: "admin-1", sessionId: "session-1" });
  });

  it("seller guard refuses when the seller is no longer approved, allows when approved", async () => {
    await expect(lockSellerSessionForWrite(revokedTx() as never, "session-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(lockSellerSessionForWrite(liveTx("seller-user-1") as never, "session-1")).resolves.toMatchObject({
      userId: "seller-user-1",
      sellerId: "seller-1",
    });
  });

  it("customer guard still returns the owner for a live session", async () => {
    await expect(lockSessionForWrite(liveTx() as never, "session-1")).resolves.toBe("user-1");
  });
});

describe("money writes refuse a session revoked after the upfront check", () => {
  it("payment initiate creates no attempt", async () => {
    const tx = revokedTx({ paymentAttempt: { create: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontCustomerSession,
      user: { findUnique: jest.fn(async () => ({ phone: "01712345678", normalizedPhone: "01712345678", phoneVerifiedAt: new Date() })) },
      order: {
        findFirst: jest.fn(async () => ({
          id: "order-1", paymentMethod: "SSLCOMMERZ", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE",
          totalPaisa: 10000n, addressSnapshot: {}, user: { name: "Buyer", email: "b@example.com", phone: "01712345678" },
        })),
      },
      paymentAttempt: { findFirst: jest.fn(async () => null), create: jest.fn(async () => ({})) },
    };
    const client = { publicConfig: jest.fn(() => ({ webPublicUrl: "https://web", apiPublicUrl: "https://api", isLive: false })), init: jest.fn() };
    const service = new PaymentsService(prisma as never, {} as never, {} as never, client as never);
    await expect(service.initiate(TOKEN, "order-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.paymentAttempt.create).not.toHaveBeenCalled();
    expect(client.init).not.toHaveBeenCalled();
  });

  it("payment initiate allowed path creates the attempt and returns the gateway URL", async () => {
    const attempt = { id: "attempt-1", tranId: "ANAN1", orderId: "order-1", provider: "SSLCOMMERZ" };
    const tx = liveTx("user-1", {
      paymentAttempt: {
        create: jest.fn(async () => attempt),
        update: jest.fn(async () => ({ ...attempt, gatewayUrl: "https://gateway" })),
      },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontCustomerSession,
      user: { findUnique: jest.fn(async () => ({ phone: "01712345678", normalizedPhone: "01712345678", phoneVerifiedAt: new Date() })) },
      order: {
        findFirst: jest.fn(async () => ({
          id: "order-1", paymentMethod: "SSLCOMMERZ", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE",
          totalPaisa: 10000n, addressSnapshot: {}, user: { name: "Buyer", email: "b@example.com", phone: "01712345678" },
        })),
      },
      paymentAttempt: { findFirst: jest.fn(async () => null) },
    };
    const client = {
      publicConfig: jest.fn(() => ({ webPublicUrl: "https://web", apiPublicUrl: "https://api", isLive: false })),
      init: jest.fn(async () => ({ sessionKey: "key", gatewayUrl: "https://gateway" })),
    };
    const service = new PaymentsService(prisma as never, {} as never, {} as never, client as never);
    await expect(service.initiate(TOKEN, "order-1")).resolves.toMatchObject({ gatewayUrl: "https://gateway", replayed: false });
    expect(tx.paymentAttempt.create).toHaveBeenCalled();
  });

  it("MFS submit creates no payment claim", async () => {
    const tx = revokedTx({ mfsPayment: { create: jest.fn(async () => ({})), update: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontCustomerSession,
      order: { findFirst: jest.fn(async () => ({ id: "order-1", paymentMethod: "BKASH", paymentStatus: "UNPAID", status: "PENDING_SELLER_ACCEPTANCE", totalPaisa: 10000n })) },
      mfsPaymentSetting: { findMany: jest.fn(async () => ["BKASH", "NAGAD", "ROCKET", "UPAY"].map((platform) => ({ platform, enabled: true, accountNumber: "01712345678" }))) },
      mfsPayment: { findUnique: jest.fn(async () => null), findFirst: jest.fn(async () => null) },
    };
    const service = new MfsPaymentsService(prisma as never, {} as never, {} as never);
    await expect(
      service.submitPayment(TOKEN, { orderId: "order-1", platform: "BKASH", senderNumber: "01712345678", trxId: "ABC12345" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.mfsPayment.create).not.toHaveBeenCalled();
  });

  it("seller payout request creates no payout", async () => {
    const tx = revokedTx({ sellerPayout: { create: jest.fn(async () => ({})), count: jest.fn(async () => 0) } });
    const prisma = { $transaction: txRunner(tx) };
    const auth = { seller: jest.fn(async () => ({ id: "seller-1", userId: "user-1", sessionId: "session-1", storeName: "Shop", storeSlug: "shop" })) };
    const service = new SellerFinanceService(prisma as never, auth as never);
    await expect(
      service.requestPayout(TOKEN, { method: "BKASH", accountReference: "01712345678" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.sellerPayout.create).not.toHaveBeenCalled();
  });

  it("admin payout review writes nothing", async () => {
    const tx = revokedTx({ sellerPayout: { findUnique: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 1 })) } });
    const prisma = { $transaction: txRunner(tx) };
    const auth = { admin: jest.fn(async () => ({ userId: "admin-1", role: "ADMIN", sessionId: "session-1" })) };
    const service = new AdminFinanceService(prisma as never, auth as never);
    await expect(service.review(TOKEN, "payout-1", { action: "APPROVE" })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.sellerPayout.findUnique).not.toHaveBeenCalled();
  });

  it("seller order accept writes nothing", async () => {
    const tx = revokedTx({ sellerOrder: { findFirst: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 1 })) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: {
        findFirst: jest.fn(async () => ({
          id: "session-1", userId: "user-1",
          user: { sellerProfile: { id: "seller-1", storeName: "Shop", storeSlug: "shop" } },
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const service = new SellerOrdersService(prisma as never, {} as never, {} as never);
    await expect(service.changeOrderStatus(TOKEN, "seller-order-1", "accept")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.sellerOrder.findFirst).not.toHaveBeenCalled();
  });

  it("digital order creation writes nothing", async () => {
    const tx = revokedTx({ digitalOrder: { create: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      digitalOrder: { findUnique: jest.fn(async () => null) },
      digitalPlan: {
        findMany: jest.fn(async () => [{
          id: "plan-1", productId: "product-1", name: "Monthly", pricePaisa: 10000n, costPaisa: null, durationDays: 30,
          product: { nameEn: "Gift card", costPaisa: 9000n, deliveryMode: "MANUAL", type: { code: "GIFT", inputSchema: null } },
        }]),
      },
    };
    const auth = { customer: jest.fn(async () => ({ userId: "user-1", sessionId: "session-1", role: "CUSTOMER", name: "Buyer", phone: null, email: null })) };
    const promotions = { quote: jest.fn(async () => { throw new Error("quote must not run"); }) };
    const service = new DigitalCatalogService(prisma as never, auth as never, promotions as never);
    await expect(
      service.createOrder(TOKEN, { idempotencyKey: "idem-1", items: [{ planId: "plan-1", quantity: 1 }] } as never),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.digitalOrder.create).not.toHaveBeenCalled();
    expect(promotions.quote).not.toHaveBeenCalled();
  });

  it("preorder reservation cancel writes nothing", async () => {
    const tx = revokedTx({ preOrderReservation: { update: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1", user: { sellerProfile: null } })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      preOrderReservation: { findFirst: jest.fn(async () => ({ id: "res-1", campaignId: "camp-1", status: "RESERVED", paidPaisa: 0n })) },
    };
    const service = new PreOrderService(prisma as never, {} as never);
    await expect(service.cancelMyReservation(TOKEN, "res-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.preOrderReservation.update).not.toHaveBeenCalled();
  });
});

describe("credential/profile writes refuse a session revoked after the upfront check", () => {
  it("profile update writes nothing; allowed path updates", async () => {
    const make = (tx: unknown) => {
      const prisma = {
        $transaction: txRunner(tx),
        customerSession: upfrontCustomerSession,
        user: {
          findUnique: jest.fn(async () => ({ email: "old@example.com", normalizedEmail: "old@example.com" })),
          update: jest.fn(async () => ({ id: "user-1", name: "New" })),
        },
      };
      return new CustomersService(prisma as never, {} as never);
    };
    const badTx = revokedTx({ user: { update: jest.fn(async () => ({})) } });
    await expect(make(badTx).updateProfile(TOKEN, { name: "New" } as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(badTx.user.update).not.toHaveBeenCalled();

    const goodTx = liveTx("user-1", { user: { update: jest.fn(async () => ({ id: "user-1", name: "New", email: "old@example.com" })) } });
    await expect(make(goodTx).updateProfile(TOKEN, { name: "New" } as never)).resolves.toMatchObject({
      user: { name: "New" },
    });
    expect(goodTx.user.update).toHaveBeenCalled();
  });

  it("set-password writes nothing", async () => {
    const tx = revokedTx({ user: { update: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: {
        findFirst: jest.fn(async () => ({
          id: "session-1", userId: "user-1",
          user: { id: "user-1", email: "b@example.com", passwordHash: null, isActive: true },
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      user: { update: jest.fn(async () => ({})) },
    };
    const service = new PasswordAuthService(prisma as never, {} as never, {} as never, {} as never);
    await expect(
      service.setPassword(TOKEN, { newPassword: "Str0ng!Passw0rd", confirmPassword: "Str0ng!Passw0rd" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("TOTP begin writes no pending secret", async () => {
    const tx = revokedTx({ user: { update: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: {
        findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1" })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      user: {
        findUnique: jest.fn(async () => ({
          id: "user-1", name: "Buyer", email: "b@example.com", phone: null, role: "CUSTOMER",
          isSuperAdmin: false, isActive: true, emailVerifiedAt: new Date(), phoneVerifiedAt: null,
          passwordHash: null, mfaEnabled: false, mfaSecret: null, mfaEnrolledAt: null,
          mfaRecoveryCodes: null, sellerProfile: null,
        })),
        update: jest.fn(async () => ({})),
      },
    };
    const service = new CustomerTotpService(prisma as never);
    await expect(service.begin(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});
