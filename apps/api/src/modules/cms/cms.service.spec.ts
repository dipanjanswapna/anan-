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
