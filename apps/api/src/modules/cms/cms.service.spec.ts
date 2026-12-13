import { CmsService, type CmsEntity } from "./cms.service";

/**
 * Guards the approval column each CMS entity actually has.
 *
 * `20261201140000_schema_drift_alignment` renamed `approvedByUserId` to
 * `approvedById` on six CMS tables but left `CmsHeroSlide` untouched, while the
 * service builds the update payload as a dynamic record. A mismatch therefore
 * compiles and only fails when an Admin approves or publishes content.
 */
type PublicationFields = (entity: CmsEntity, status: string, actorUserId: string) => Record<string, unknown>;

describe("CmsService publication fields", () => {
  const service = new CmsService(undefined as never, undefined as never, undefined as never);
  const publicationFields = (service as unknown as { publicationFields: PublicationFields }).publicationFields.bind(service);

  it("stamps approvedById on the renamed CMS tables", () => {
    for (const entity of ["banners", "pages", "sections", "campaigns", "blog", "announcements"] as const) {
      const approved = publicationFields(entity, "APPROVED", "u_1");
      expect(approved).toEqual({ status: "APPROVED", approvedById: "u_1" });
      expect(approved).not.toHaveProperty("approvedByUserId");

      const published = publicationFields(entity, "PUBLISHED", "u_1");
      expect(published.approvedById).toBe("u_1");
      expect(published.publishedAt).toBeInstanceOf(Date);
    }
  });

  it("keeps approvedByUserId for hero slides, whose column was never renamed", () => {
    const approved = publicationFields("hero", "APPROVED", "u_1");
    expect(approved).toEqual({ status: "APPROVED", approvedByUserId: "u_1" });
    expect(approved).not.toHaveProperty("approvedById");
  });

  it("writes only the status for navigation links, which have no approver column", () => {
    expect(publicationFields("navigation", "PUBLISHED", "u_1")).toEqual({ status: "PUBLISHED" });
  });

  it("does not touch the approver when the target status is not an approval", () => {
    expect(publicationFields("pages", "DRAFT", "u_1")).toEqual({ status: "DRAFT" });
    expect(publicationFields("pages", "REVIEW", "u_1")).toEqual({ status: "REVIEW" });
    expect(publicationFields("pages", "ARCHIVED", "u_1")).toEqual({ status: "ARCHIVED" });
  });
});

describe("CmsService media approval and event audit", () => {
  const prisma: any = {
    cmsMediaAsset: { findUnique: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    cmsAuditLog: { create: jest.fn() },
    cmsContentEvent: { create: jest.fn() },
    cmsPageSection: { updateMany: jest.fn() },
  };
  const access: any = { anyOf: jest.fn().mockResolvedValue({ id: "admin-1", role: "ADMIN" }) };
  const service = new CmsService(prisma, undefined as never, undefined as never, access as never);
  const reviewMedia = (service as any).reviewMedia.bind(service);
  const recordEvent = (service as any).recordEvent.bind(service);
  const readPublicMedia = (service as any).readPublicMedia.bind(service);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.cmsAuditLog.create.mockResolvedValue({ id: "audit-1" });
    access.anyOf.mockResolvedValue({ id: "admin-1", role: "ADMIN" });
  });

  it("approves media, stamps the approver, and writes an audit row", async () => {
    prisma.cmsMediaAsset.findUnique.mockResolvedValue({ id: "m1", fileName: "hero.png", approvalStatus: "PENDING" });
    prisma.cmsMediaAsset.update.mockResolvedValue({ id: "m1", approvalStatus: "APPROVED" });

    const result = await reviewMedia("Bearer admin", "m1", { decision: "APPROVE" });
    expect(result.approvalStatus).toBe("APPROVED");
    expect(prisma.cmsMediaAsset.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "m1" },
      data: expect.objectContaining({ approvalStatus: "APPROVED", approvedById: "admin-1", approvedByAt: expect.any(Date) }),
    }));
    expect(prisma.cmsAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "CMS_MEDIA_APPROVE", entityType: "MEDIA_ASSET", entityId: "m1" }),
    }));
  });

  it("rejects media and refuses unknown decisions", async () => {
    prisma.cmsMediaAsset.findUnique.mockResolvedValue({ id: "m1", fileName: "x.png" });
    prisma.cmsMediaAsset.update.mockResolvedValue({ id: "m1", approvalStatus: "REJECTED" });
    const out = await reviewMedia("Bearer admin", "m1", { decision: "REJECT" });
    expect(out.approvalStatus).toBe("REJECTED");
    await expect(reviewMedia("Bearer admin", "m1", { decision: "MAYBE" })).rejects.toThrow('decision must be "APPROVE" or "REJECT"');
  });

  it("serves public media only when APPROVED", async () => {
    prisma.cmsMediaAsset.findFirst.mockResolvedValue(null);
    await expect(readPublicMedia("m1")).rejects.toThrow("Media not found.");
    expect(prisma.cmsMediaAsset.findFirst).toHaveBeenCalledWith({
      where: { id: "m1", archivedAt: null, approvalStatus: "APPROVED" },
    });
  });

  it("propagates event write failures instead of swallowing them, and counts section views", async () => {
    prisma.cmsContentEvent.create.mockRejectedValue(new Error("db down"));
    await expect(recordEvent("page", "p1", "VIEW")).rejects.toThrow("db down");

    prisma.cmsContentEvent.create.mockResolvedValue({ id: "e1" });
    prisma.cmsPageSection.updateMany.mockResolvedValue({ count: 1 });
    const result = await recordEvent("section", "s1", "VIEW");
    expect(result.recorded).toBe(true);
    expect(prisma.cmsPageSection.updateMany).toHaveBeenCalledWith({
      where: { id: "s1" }, data: { viewCount: { increment: 1 } },
    });
  });
});
