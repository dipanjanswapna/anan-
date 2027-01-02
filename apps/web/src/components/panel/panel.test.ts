import { describe, expect, it } from "vitest";
import { paginate, parseSavedViews, prettyStatus, sortRows, taka, trendLabel } from "./panel-lib";

describe("panel-lib", () => {
  it("formats paisa as taka", () => {
    expect(taka("123456")).toBe("৳1,234.56");
    expect(taka(0)).toBe("৳0.00");
    expect(taka(null)).toBe("৳0");
    expect(taka("-500")).toBe("-৳5.00");
  });
  it("prettifies statuses", () => {
    expect(prettyStatus("PENDING_SELLER_ACCEPTANCE")).toBe("Pending Seller Acceptance");
  });
  it("sorts numbers and strings both ways", () => {
    const rows = [{ n: 3 }, { n: 1 }, { n: 2 }];
    expect(sortRows(rows, (r) => r.n, "asc").map((r) => r.n)).toEqual([1, 2, 3]);
    expect(sortRows(rows, (r) => r.n, "desc").map((r) => r.n)).toEqual([3, 2, 1]);
    expect(sortRows(rows, null, "asc")).toBe(rows);
  });
  it("paginates with clamping", () => {
    expect(paginate([1, 2, 3, 4, 5], 99, 2)).toEqual({ pageRows: [5], totalPages: 3, page: 3 });
    expect(paginate([], 1, 15).totalPages).toBe(1);
  });
  it("parses saved views defensively", () => {
    expect(parseSavedViews(null)).toEqual([]);
    expect(parseSavedViews("not json")).toEqual([]);
    expect(parseSavedViews(JSON.stringify([{ name: "VIP", query: "vip", filters: {} }, { bad: 1 }])))
      .toEqual([{ name: "VIP", query: "vip", filters: {} }]);
  });
  it("labels trends", () => {
    expect(trendLabel(12.5)).toEqual({ text: "▲ 12.5%", tone: "up" });
    expect(trendLabel(-3)).toEqual({ text: "▼ 3%", tone: "down" });
    expect(trendLabel(null).tone).toBe("flat");
  });
});
