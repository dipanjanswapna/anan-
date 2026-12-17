/**
 * Pure client helpers for the order history list. The API validates the same
 * values again; these helpers keep the URL short and deterministic.
 */

export type OrderHistoryStatus = "ALL" | "ON_THE_WAY" | "DELIVERED" | "CANCELLED" | "RETURNED";
export type OrderHistoryPeriod = "ALL" | "30" | "180";
export type OrderHistorySort = "newest" | "oldest" | "total_desc";

export type OrderHistoryFilters = {
  status: OrderHistoryStatus;
  search: string;
  period: OrderHistoryPeriod;
  sort: OrderHistorySort;
  page: number;
  limit?: number;
};

export type OrderHistoryCounts = {
  all: number;
  onTheWay: number;
  delivered: number;
  cancelled: number;
  returned: number;
};

export type OrderHistoryPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
};

export const ORDER_HISTORY_STATUS_TABS: ReadonlyArray<{ value: OrderHistoryStatus; label: string; countKey: keyof OrderHistoryCounts }> = [
  { value: "ALL", label: "All", countKey: "all" },
  { value: "ON_THE_WAY", label: "On the way", countKey: "onTheWay" },
  { value: "DELIVERED", label: "Delivered", countKey: "delivered" },
  { value: "CANCELLED", label: "Cancelled", countKey: "cancelled" },
  { value: "RETURNED", label: "Returned", countKey: "returned" },
];

export const ORDER_HISTORY_PERIODS: ReadonlyArray<{ value: OrderHistoryPeriod; label: string }> = [
  { value: "ALL", label: "All time" },
  { value: "30", label: "Last 30 days" },
  { value: "180", label: "Last 6 months" },
];

export const ORDER_HISTORY_SORTS: ReadonlyArray<{ value: OrderHistorySort; label: string }> = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "total_desc", label: "Highest total" },
];

export const ORDER_HISTORY_SEARCH_MAX_LENGTH = 100;
export const ORDER_HISTORY_MAX_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Build the `/api/account/me/orders` query string. Defaults are omitted. */
export function orderHistoryQuery(filters: OrderHistoryFilters, now: Date = new Date()): string {
  const params = new URLSearchParams();
  const page = Number.isFinite(filters.page) ? Math.max(1, Math.trunc(filters.page)) : 1;
  if (page > 1) params.set("page", String(page));
  if (filters.limit !== undefined && Number.isFinite(filters.limit)) {
    params.set("limit", String(Math.min(ORDER_HISTORY_MAX_LIMIT, Math.max(1, Math.trunc(filters.limit)))));
  }
  if (filters.status !== "ALL") params.set("status", filters.status);
  const search = filters.search.trim().slice(0, ORDER_HISTORY_SEARCH_MAX_LENGTH);
  if (search) params.set("search", search);
  if (filters.period !== "ALL") {
    const days = Number(filters.period);
    if (Number.isFinite(days) && days > 0) {
      params.set("from", new Date(now.getTime() - days * DAY_MS).toISOString());
    }
  }
  if (filters.sort !== "newest") params.set("sort", filters.sort);
  return params.toString();
}

/** Human-readable "Showing 11–20 of 25 orders"; null when there are none. */
export function orderHistoryRange(pagination: OrderHistoryPagination | null | undefined): { from: number; to: number; total: number } | null {
  if (!pagination || pagination.total <= 0) return null;
  const limit = Math.max(1, pagination.limit);
  const page = Math.max(1, pagination.page);
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, pagination.total);
  return from > pagination.total ? null : { from, to, total: pagination.total };
}

/** True when any search, status or time filter is active (page is not a filter). */
export function hasActiveOrderHistoryFilters(filters: Pick<OrderHistoryFilters, "status" | "search" | "period">): boolean {
  return filters.status !== "ALL" || filters.search.trim() !== "" || filters.period !== "ALL";
}
