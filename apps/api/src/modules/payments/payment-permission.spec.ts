/* eslint-disable @typescript-eslint/no-explicit-any */
import { ForbiddenException } from "@nestjs/common";
import { PaymentsService } from "./payments.service";

/**
 * Who may see the payment review queue.
 *
 * ADMIN has full access (unchanged). A STAFF account needs an explicit row,
 * and the row may use the shared `payments:manage` name or the older
 * `PAYMENTS_REVIEW` name, so existing grants keep working.
 */

function serviceWith(role: string, permissions: string[]) {
  const prisma: any = {
    customerSession: {
      findFirst: async () => ({ id: "session-1", userId: "u1", user: { role, isSuperAdmin: false, adminPermissions: permissions.map((permission) => ({ permission })) } }),
      updateMany: async () => ({ count: 1 }),
    },
    paymentAttempt: { findMany: async () => [] },
  };
  return new PaymentsService(prisma, {} as never, {} as never, {} as never);
}

describe("payment review permission", () => {
  it("lets an ADMIN open the review queue", async () => {
    await expect(serviceWith("ADMIN", []).listReviewQueue("Bearer " + "a".repeat(48))).resolves.toEqual({ attempts: [] });
  });

  it("lets a STAFF account with payments:manage in", async () => {
    await expect(serviceWith("STAFF", ["payments:manage"]).listReviewQueue("Bearer " + "a".repeat(48))).resolves.toEqual({ attempts: [] });
  });

  it("still honours the older PAYMENTS_REVIEW grant", async () => {
    await expect(serviceWith("STAFF", ["PAYMENTS_REVIEW"]).listReviewQueue("Bearer " + "a".repeat(48))).resolves.toEqual({ attempts: [] });
  });

  it("refuses a STAFF account without the row", async () => {
    await expect(serviceWith("STAFF", []).listReviewQueue("Bearer " + "a".repeat(48))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses another permission as a substitute", async () => {
    await expect(serviceWith("STAFF", ["catalog:manage"]).listReviewQueue("Bearer " + "a".repeat(48))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
