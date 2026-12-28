import { AnalyticsService } from "./analytics.service";

/**
 * Session-guard exception, proven: pageview/vitals ingest is anonymous by
 * design (no account id stored), so it must keep accepting guest events
 * with no session at all. The admin overview read stays admin-checked.
 */

function makeService() {
  const prisma: any = {};
  const config: any = { get: jest.fn(() => undefined) };
  const access: any = {
    anyAdmin: jest.fn(async () => {
      throw new Error("unauthorized");
    }),
  };
  return { service: new AnalyticsService(prisma, config, access), access };
}

describe("analytics anonymous ingest exception", () => {
  it("accepts a guest pageview with no session", () => {
    const { service } = makeService();
    expect(
      service.recordPageView({ path: "/products", referrerHost: null, visitorHash: "abc123" }),
    ).toEqual({ accepted: true });
  });

  it("accepts a guest web vital with no session", () => {
    const { service } = makeService();
    expect(service.recordWebVital({ path: "/products", metric: "LCP", value: 1200 })).toEqual({
      accepted: true,
    });
  });

  it("still rejects malformed anonymous input", () => {
    const { service } = makeService();
    expect(
      service.recordPageView({ path: "/admin/platform", referrerHost: null, visitorHash: "abc123" }),
    ).toEqual({ accepted: false });
    expect(service.recordWebVital({ path: "/products", metric: "NOPE", value: 1 })).toEqual({
      accepted: false,
    });
  });

  it("admin overview still requires an admin session", async () => {
    const { service, access } = makeService();
    await expect(service.getAdminOverview(undefined)).rejects.toThrow("unauthorized");
    expect(access.anyAdmin).toHaveBeenCalled();
  });
});
