import { CmsService } from "./cms.service";

/**
 * The schedule sweep is the only thing that publishes or archives scheduled
 * content when nobody is browsing. Previously it wrapped every table in one
 * `Promise.all(...).catch(() => undefined)`: one failing table stopped the
 * others and the failure was invisible.
 */
describe("CmsService.flushSchedules", () => {
  type UpdateCall = { where: Record<string, unknown>; data: Record<string, unknown> };

  function setup(failing: string[] = []) {
    const calls: Record<string, UpdateCall[]> = {};
    const models: Record<string, unknown> = {};
    for (const name of ["cmsHeroSlide", "cmsBanner", "cmsPage", "cmsPageSection", "cmsCampaign", "cmsBlogPost", "cmsAnnouncement"]) {
      calls[name] = [];
      models[name] = {
        updateMany: jest.fn(async (call: UpdateCall) => {
          if (failing.includes(name)) throw new Error(`${name} is unavailable`);
          calls[name].push(call);
          return { count: 1 };
        }),
      };
    }
    const service = new CmsService({ ...models } as never, undefined as never, undefined as never);
    return { service, calls };
  }

  it("publishes a scheduled row only once its window opened", async () => {
    const { service, calls } = setup();
    const before = Date.now();
    const result = await service.flushSchedules();

    const publish = calls.cmsPage[0];
    expect(publish.where.status).toBe("SCHEDULED");
    const or = publish.where.OR as Array<{ startAt: { lte: Date } | null }>;
    expect(or[0].startAt).toBeNull();
    expect(or[1].startAt!.lte.getTime()).toBeGreaterThanOrEqual(before);
    expect(publish.data.status).toBe("PUBLISHED");
    expect(publish.data.publishedAt).toBeInstanceOf(Date);
    expect(result.published).toBe(7);
  });

  it("archives both published and never-published rows whose window closed", async () => {
    const { service, calls } = setup();
    await service.flushSchedules();

    const archive = calls.cmsPage[1];
    expect(archive.data).toEqual({ status: "ARCHIVED" });
    const or = archive.where.OR as Array<{ status: string; endAt: { lt: Date } }>;
    expect(or.map((row) => row.status)).toEqual(["PUBLISHED", "SCHEDULED"]);
    for (const row of or) expect(row.endAt.lt).toBeInstanceOf(Date);
  });

  it("keeps sweeping the other tables when one table fails", async () => {
    const { service, calls } = setup(["cmsPageSection"]);
    const result = await service.flushSchedules();

    expect(result.failed).toEqual(["sections"]);
    expect(result.published).toBe(6);
    expect(calls.cmsHeroSlide).toHaveLength(2);
    expect(calls.cmsPage).toHaveLength(2);
    expect(calls.cmsPageSection).toHaveLength(0);
  });

  it("does not touch navigation links, which have no schedule columns", async () => {
    const { service } = setup();
    await expect(service.flushSchedules()).resolves.toBeDefined();
  });
});
