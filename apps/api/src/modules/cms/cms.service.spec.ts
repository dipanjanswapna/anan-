import { CmsService } from "./cms.service";

describe("CmsService publicHome TOP_CATEGORIES", () => {
  it("uses descendant-aggregated category counts, not direct-only counts", async () => {
    const section = {
      id: "section-1",
      sectionType: "TOP_CATEGORIES",
      surface: "HOMEPAGE",
      status: "PUBLISHED",
      sortOrder: 1,
      config: { limit: 6 },
      content: {},
    };
    const prisma = {
      cmsHeroSlide: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findMany: jest.fn().mockResolvedValue([]) },
      cmsBanner: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findMany: jest.fn().mockResolvedValue([]) },
      cmsAnnouncement: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findFirst: jest.fn().mockResolvedValue(null) },
      cmsPage: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      cmsCampaign: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      cmsBlogPost: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      cmsPageSection: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findMany: jest.fn().mockResolvedValue([section]) },
      cmsSetting: { findMany: jest.fn().mockResolvedValue([]) },
      cmsTranslation: { findMany: jest.fn().mockResolvedValue([]) },
      cmsSchedule: { findMany: jest.fn().mockResolvedValue([]) },
      cmsContentEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const catalog = {
      getCategories: jest.fn().mockResolvedValue([
        { id: "mother", nameEn: "Fashion", slug: "fashion", parentId: null, productCount: 5, ownProductCount: 0 },
        { id: "child", nameEn: "Women", slug: "women", parentId: "mother", productCount: 5, ownProductCount: 5 },
        { id: "other", nameEn: "Beauty", slug: "beauty", parentId: null, productCount: 2, ownProductCount: 2 },
      ]),
    };
    const service = new CmsService(prisma as never, catalog as never, {} as never);

    const home = await service.publicHome();

    expect(catalog.getCategories).toHaveBeenCalledTimes(1);
    expect((home.sections[0] as { categories?: unknown }).categories).toEqual([
      expect.objectContaining({ slug: "fashion", productCount: 5 }),
      expect.objectContaining({ slug: "beauty", productCount: 2 }),
    ]);
  });
});
