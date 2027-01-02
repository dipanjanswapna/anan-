import { bucketByDay, clampInt, cleanTags, csvCell, seoScore, slugify, toCsv, trendPct } from "./panel-helpers";
import { AdminPanelService } from "./admin-panel.service";
import { SellerPanelService } from "./seller-panel.service";

describe("panel helpers", () => {
  it("clamps integers and falls back", () => {
    expect(clampInt("500", 14, 7, 90)).toBe(90);
    expect(clampInt("x", 14, 7, 90)).toBe(14);
    expect(clampInt(3, 14, 7, 90)).toBe(7);
  });
  it("escapes CSV and neutralises formulas", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(toCsv(["a"], [[1]])).toBe("a\r\n1\r\n");
  });
  it("trend is null without a baseline", () => {
    expect(trendPct(10, 0)).toBeNull();
    expect(trendPct(0, 0)).toBe(0);
    expect(trendPct(150, 100)).toBe(50);
  });
  it("buckets by Dhaka day with zero-filled gaps", () => {
    const now = new Date("2026-12-29T12:00:00Z");
    const rows = bucketByDay([{ createdAt: now, totalPaisa: 500n }], 7, now);
    expect(rows).toHaveLength(7);
    expect(rows[6].orders).toBe(1);
    expect(rows[6].revenuePaisa).toBe("500");
    expect(rows[0].orders).toBe(0);
  });
  it("seo score lists what is missing", () => {
    const full = seoScore({ nameEn: "A very nice cotton panjabi", nameBn: "পাঞ্জাবি", shortDescriptionEn: "Soft",
      descriptionEn: "x".repeat(90), seoTitle: "t", seoDescription: "d", brand: "ANAN",
      tags: ["a", "b", "c"], imageCount: 4, pricePaisa: 1000n });
    expect(full.score).toBe(100);
    const bare = seoScore({ nameEn: "Tee" });
    expect(bare.score).toBeLessThan(20);
    expect(bare.missing).toContain("Bangla title");
  });
  it("cleans tags and slugifies", () => {
    expect(cleanTags([" vip ", "vip", "", "Dhaka"])).toEqual(["vip", "Dhaka"]);
    expect(slugify("Men's Cotton T-Shirt!")).toBe("men-s-cotton-t-shirt");
  });
});

describe("panel guards refuse without a session", () => {
  const prisma = {} as never;
  const access = {
    anyAdmin: async () => { throw new Error("401"); },
    require: async () => { throw new Error("401"); },
  } as never;
  it("admin dashboard refuses", async () => {
    await expect(new AdminPanelService(prisma, access).dashboard(undefined)).rejects.toThrow("401");
  });
  it("admin export refuses", async () => {
    await expect(new AdminPanelService(prisma, access).exportCsv(undefined, "orders")).rejects.toThrow("401");
  });
  it("seller dashboard refuses a missing bearer", async () => {
    await expect(new SellerPanelService(prisma).dashboard(undefined)).rejects.toThrow(/seller session/);
  });
  it("seller bulk refuses a malformed bearer", async () => {
    await expect(new SellerPanelService(prisma).productsBulk("Bearer short", { ids: ["x"] })).rejects.toThrow(/seller session/);
  });
});
