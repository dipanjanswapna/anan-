import { PromotionsService } from "./promotions.service";

/**
 * Expiry is the only thing that closes a promotion when nobody is shopping.
 * A code whose own `endsAt` was null used to stay `isActive` after its
 * campaign ended: the Admin list showed it as usable while checkout refused it.
 */
describe("PromotionsService.runDuePromotions", () => {
  type Call = { where: Record<string, unknown>; data: Record<string, unknown> };

  function setup() {
    const campaigns: Call[] = [];
    const codes: Call[] = [];
    const prisma = {
      discountCampaign: {
        updateMany: jest.fn(async (call: Call) => {
          campaigns.push(call);
          return { count: 2 };
        }),
      },
      promoCode: {
        updateMany: jest.fn(async (call: Call) => {
          codes.push(call);
          return { count: codes.length === 1 ? 3 : 4 };
        }),
      },
    };
    const service = new PromotionsService(prisma as never, undefined as never, undefined as never);
    return { service, campaigns, codes };
  }

  it("expires an active or paused campaign whose end passed", async () => {
    const { service, campaigns } = setup();
    await service.runDuePromotions();

    expect(campaigns[0].data).toEqual({ status: "EXPIRED" });
    const where = campaigns[0].where as { status: { in: string[] }; endsAt: { not: null; lte: Date } };
    expect(where.status.in).toEqual(["ACTIVE", "PAUSED"]);
    expect(where.endsAt.not).toBeNull();
    expect(where.endsAt.lte).toBeInstanceOf(Date);
  });

  it("deactivates a code with its own end date", async () => {
    const { service, codes } = setup();
    const result = await service.runDuePromotions();

    expect(codes[0].where).toMatchObject({ isActive: true, endsAt: { not: null } });
    expect(codes[0].data).toEqual({ isActive: false });
    expect(result.expiredCodes).toBe(3);
  });

  it("deactivates a code whose campaign ended or expired", async () => {
    const { service, codes } = setup();
    const result = await service.runDuePromotions();

    const where = codes[1].where as { isActive: boolean; campaign: { OR: Array<Record<string, unknown>> } };
    expect(where.isActive).toBe(true);
    expect(where.campaign.OR).toEqual([{ endsAt: { not: null, lte: expect.any(Date) } }, { status: "EXPIRED" }]);
    expect(result.codesFromExpiredCampaigns).toBe(4);
    expect(result.expiredCampaigns).toBe(2);
  });
});
