import { describe, expect, it } from "vitest";
import {
  hasActiveOrderHistoryFilters,
  orderHistoryQuery,
  orderHistoryRange,
  ORDER_HISTORY_STATUS_TABS,
  type OrderHistoryFilters,
} from "./order-history";

const base: OrderHistoryFilters = { status: "ALL", search: "", period: "ALL", sort: "newest", page: 1 };
const NOW = new Date("2026-12-17T12:00:00.000Z");

describe("orderHistoryQuery", () => {
  it("omits defaults so the first page has a clean URL", () => {
    expect(orderHistoryQuery(base, NOW)).toBe("");
  });

  it("serialises status, search, sort and bounded paging", () => {
    const query = orderHistoryQuery(
      { status: "ON_THE_WAY", search: "  blue kurti  ", period: "ALL", sort: "total_desc", page: 3, limit: 999 },
      NOW,
    );
    const params = new URLSearchParams(query);
    expect(params.get("status")).toBe("ON_THE_WAY");
    expect(params.get("search")).toBe("blue kurti");
    expect(params.get("sort")).toBe("total_desc");
    expect(params.get("page")).toBe("3");
    expect(params.get("limit")).toBe("50");
    expect(params.get("from")).toBeNull();
  });

  it("turns 30 and 180 day periods into an ISO from date", () => {
    expect(new URLSearchParams(orderHistoryQuery({ ...base, period: "30" }, NOW)).get("from")).toBe("2026-11-17T12:00:00.000Z");
    expect(new URLSearchParams(orderHistoryQuery({ ...base, period: "180" }, NOW)).get("from")).toBe("2026-06-20T12:00:00.000Z");
  });

  it("clamps invalid page/limit and truncates the search", () => {
    const params = new URLSearchParams(
      orderHistoryQuery({ ...base, page: Number.NaN, limit: 0, search: "x".repeat(150) }, NOW),
    );
    expect(params.get("page")).toBeNull();
    expect(params.get("limit")).toBe("1");
    expect(params.get("search")?.length).toBe(100);
  });
});

describe("orderHistoryRange and filter state", () => {
  it("computes the visible range from real pagination", () => {
    expect(orderHistoryRange({ page: 2, limit: 10, total: 25, totalPages: 3, hasMore: true })).toEqual({ from: 11, to: 20, total: 25 });
    expect(orderHistoryRange({ page: 3, limit: 10, total: 25, totalPages: 3, hasMore: false })).toEqual({ from: 21, to: 25, total: 25 });
    expect(orderHistoryRange({ page: 1, limit: 20, total: 0, totalPages: 0, hasMore: false })).toBeNull();
  });

  it("reports active filters only for search, status or period", () => {
    expect(hasActiveOrderHistoryFilters({ status: "ALL", search: "  ", period: "ALL" })).toBe(false);
    expect(hasActiveOrderHistoryFilters({ status: "DELIVERED", search: "", period: "ALL" })).toBe(true);
    expect(hasActiveOrderHistoryFilters({ status: "ALL", search: "tee", period: "ALL" })).toBe(true);
    expect(hasActiveOrderHistoryFilters({ status: "ALL", search: "", period: "30" })).toBe(true);
  });

  it("exposes one tab per API count key", () => {
    expect(ORDER_HISTORY_STATUS_TABS.map((tab) => tab.countKey)).toEqual(["all", "onTheWay", "delivered", "cancelled", "returned"]);
  });
});
