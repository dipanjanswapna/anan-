import { NotFoundException } from "@nestjs/common";
import { SellerApplicationsService } from "./seller-applications.service";

function onboardingMock() {
  return { enforceCapacityAndDuplicates: jest.fn(async () => ({ phoneRequired: false, otpEnabled: false, maxPending: 50 })) };
}

describe("Seller application status", () => {
  it("returns the latest application for an email", async () => {
    const prisma: any = {
      sellerApplication: {
        findFirst: jest.fn(async () => ({ id: "app-1", storeName: "Ayesha Store", status: "PENDING", createdAt: new Date("2026-12-20T00:00:00Z") })),
      },
    };
    const service = new SellerApplicationsService(prisma, onboardingMock() as never);
    const result: any = await service.statusByEmail("Ayesha@Example.com");
    expect(result.application.id).toBe("app-1");
    expect(result.application.status).toBe("PENDING");
    expect(prisma.sellerApplication.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "ayesha@example.com" } }));
  });

  it("throws NotFoundException when no application exists", async () => {
    const prisma: any = { sellerApplication: { findFirst: jest.fn(async () => null) } };
    const service = new SellerApplicationsService(prisma, onboardingMock() as never);
    await expect(service.statusByEmail("nobody@example.com")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("throws BadRequestException for empty email", async () => {
    const prisma: any = { sellerApplication: { findFirst: jest.fn() } };
    const service = new SellerApplicationsService(prisma, onboardingMock() as never);
    await expect(service.statusByEmail("   ")).rejects.toThrow();
  });
});