import type { Prisma } from "@prisma/client";

/**
 * Customer order history rules.
 *
 * The list is always scoped to the signed-in customer and bounded: filters are
 * validated instead of silently ignored, paging is capped, and the timeline
 * exposes only customer-relevant OrderEvent types (internal finance events and
 * raw gateway risk notes never leave the server).
 */

export const ORDER_HISTORY_DEFAULT_PAGE = 1;
export const ORDER_HISTORY_MAX_PAGE = 10_000;
export const ORDER_HISTORY_DEFAULT_LIMIT = 20;
export const ORDER_HISTORY_MAX_LIMIT = 50;
export const ORDER_HISTORY_SEARCH_MAX_LENGTH = 100;
export const ORDER_HISTORY_NOTE_MAX_LENGTH = 300;

export const ORDER_HISTORY_STATUS_FILTERS = ["ALL", "ON_THE_WAY", "DELIVERED", "CANCELLED", "RETURNED"] as const;
export type OrderHistoryStatusFilter = (typeof ORDER_HISTORY_STATUS_FILTERS)[number];

export const ORDER_HISTORY_SORTS = ["newest", "oldest", "total_desc"] as const;
export type OrderHistorySort = (typeof ORDER_HISTORY_SORTS)[number];

export const ORDER_HISTORY_ON_THE_WAY_statuses = [
  "PENDING_ADMIN_CONFIRMATION",
  "PENDING_SELLER_ACCEPTANCE",
  "PROCESSING",
  "PARTIALLY_SHIPPED",
  "SHIPPED",
] as const;

export type OrderHistoryQuery = {
  page: number;
  limit: number;
  skip: number;
  status: OrderHistoryStatusFilter;
  search: string;
  sort: OrderHistorySort;
  from: Date | null;
  to: Date | null;
};

export type OrderHistoryQueryResult = { ok: true; query: OrderHistoryQuery } | { ok: false; message: string };

export type OrderHistoryCounts = {
  all: number;
  onTheWay: number;
  delivered: number;
  cancelled: number;
  returned: number;
};

export type OrderHistoryEventRow = {
  id: string;
  eventType: string;
  note?: string | null;
  actorRole: string;
  createdAt: Date;
};

export type OrderHistoryEntry = {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  at: string;
  actor: "You" | "Seller" | "ANAN" | "System";
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function readString(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  return typeof value === "string" ? value : undefined;
}

function parseDateBound(value: string, endOfDay: boolean): Date | null {
  if (DATE_ONLY.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return date;
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed);
}

/**
 * Validate and normalise the list query. Every value comes from the query
 * string, so arrays/objects are ignored rather than coerced.
 */
export function parseOrderHistoryQuery(raw: Record<string, unknown> = {}): OrderHistoryQueryResult {
  const pageRaw = readString(raw, "page");
  let page = ORDER_HISTORY_DEFAULT_PAGE;
  if (pageRaw !== undefined && pageRaw !== "") {
    if (!/^\d+$/.test(pageRaw)) return { ok: false, message: "page must be a whole number." };
    page = Number(pageRaw);
    if (page < 1 || page > ORDER_HISTORY_MAX_PAGE) {
      return { ok: false, message: `page must be between 1 and ${ORDER_HISTORY_MAX_PAGE}.` };
    }
  }

  const limitRaw = readString(raw, "limit");
  let limit = ORDER_HISTORY_DEFAULT_LIMIT;
  if (limitRaw !== undefined && limitRaw !== "") {
    if (!/^\d+$/.test(limitRaw)) return { ok: false, message: "limit must be a whole number." };
    limit = Number(limitRaw);
    if (limit < 1 || limit > ORDER_HISTORY_MAX_LIMIT) {
      return { ok: false, message: `limit must be between 1 and ${ORDER_HISTORY_MAX_LIMIT}.` };
    }
  }

  const statusRaw = readString(raw, "status");
  let status: OrderHistoryStatusFilter = "ALL";
  if (statusRaw !== undefined && statusRaw !== "") {
    const candidate = statusRaw.trim().toUpperCase();
    if (!(ORDER_HISTORY_STATUS_FILTERS as readonly string[]).includes(candidate)) {
      return { ok: false, message: `status must be one of: ${ORDER_HISTORY_STATUS_FILTERS.join(", ")}.` };
    }
    status = candidate as OrderHistoryStatusFilter;
  }

  const sortRaw = readString(raw, "sort");
  let sort: OrderHistorySort = "newest";
  if (sortRaw !== undefined && sortRaw !== "") {
    if (!(ORDER_HISTORY_SORTS as readonly string[]).includes(sortRaw)) {
      return { ok: false, message: `sort must be one of: ${ORDER_HISTORY_SORTS.join(", ")}.` };
    }
    sort = sortRaw as OrderHistorySort;
  }

  const searchRaw = readString(raw, "search");
  const search = (searchRaw ?? "").trim();
  if (CONTROL_CHARS.test(search)) return { ok: false, message: "search must not contain control characters." };
  if (search.length > ORDER_HISTORY_SEARCH_MAX_LENGTH) {
    return { ok: false, message: `search must be ${ORDER_HISTORY_SEARCH_MAX_LENGTH} characters or fewer.` };
  }

  const fromRaw = readString(raw, "from");
  let from: Date | null = null;
  if (fromRaw !== undefined && fromRaw !== "") {
    from = parseDateBound(fromRaw, false);
    if (!from) return { ok: false, message: "from must be a valid ISO date." };
  }

  const toRaw = readString(raw, "to");
  let to: Date | null = null;
  if (toRaw !== undefined && toRaw !== "") {
    to = parseDateBound(toRaw, true);
    if (!to) return { ok: false, message: "to must be a valid ISO date." };
  }

  if (from && to && from.getTime() > to.getTime()) {
    return { ok: false, message: "from must not be after to." };
  }

  return {
    ok: true,
    query: { page, limit, skip: (page - 1) * limit, status, search, sort, from, to },
  };
}

/** Ownership-scoped Prisma filter for the order list and counts. */
export function orderHistoryWhere(
  userId: string,
  filters: { status: OrderHistoryStatusFilter; search: string; from: Date | null; to: Date | null },
): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [{ userId }];

  if (filters.from || filters.to) {
    const createdAt: Prisma.DateTimeFilter = {};
    if (filters.from) createdAt.gte = filters.from;
    if (filters.to) createdAt.lte = filters.to;
    and.push({ createdAt });
  }

  if (filters.search) {
    const contains = { contains: filters.search, mode: "insensitive" as const };
    and.push({
      OR: [
        { id: contains },
        { sellerOrders: { some: { seller: { storeName: contains } } } },
        {
          sellerOrders: {
            some: {
              items: {
                some: {
                  OR: [
                    { productNameEn: contains },
                    { productNameBn: contains },
                    { variantSku: contains },
                  ],
                },
              },
            },
          },
        },
      ],
    });
  }

  switch (filters.status) {
    case "ON_THE_WAY":
      and.push({ status: { in: [...ORDER_HISTORY_ON_THE_WAY_statuses] } });
      break;
    case "DELIVERED":
      and.push({ status: { in: ["DELIVERED", "PARTIALLY_COMPLETED"] } });
      break;
    case "CANCELLED":
      and.push({ status: "CANCELLED" });
      break;
    case "RETURNED":
      and.push({ sellerOrders: { some: { returnRequest: { isNot: null } } } });
      break;
    default:
      break;
  }

  return { AND: and };
}

/** Total order for stable offset paging: the id tie-break keeps pages disjoint. */
export function orderHistoryOrderBy(sort: OrderHistorySort): Prisma.OrderOrderByWithRelationInput[] {
  if (sort === "oldest") return [{ createdAt: "asc" }, { id: "asc" }];
  if (sort === "total_desc") return [{ totalPaisa: "desc" }, { createdAt: "desc" }, { id: "desc" }];
  return [{ createdAt: "desc" }, { id: "desc" }];
}

/** Tab counters: grouped statuses plus the separate "has a return request" count. */
export function buildOrderHistoryCounts(
  rows: Array<{ status: string; count: number }>,
  returned: number,
): OrderHistoryCounts {
  const byStatus = new Map<string, number>();
  for (const row of rows) byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + row.count);
  const count = (status: string) => byStatus.get(status) ?? 0;
  const onTheWay = ORDER_HISTORY_ON_THE_WAY_statuses.reduce((sum, status) => sum + count(status), 0);
  const all = [...byStatus.values()].reduce((sum, value) => sum + value, 0);
  return {
    all,
    onTheWay,
    delivered: count("DELIVERED") + count("PARTIALLY_COMPLETED"),
    cancelled: count("CANCELLED"),
    returned: Math.max(0, returned),
  };
}

type TimelineRule = { title: string; detail?: "event" | "none" | string };

const TIMELINE_RULES: Record<string, TimelineRule> = {
  ORDER_PLACED: { title: "Order placed" },
  ORDER_CREATED: { title: "Order placed" },
  PAYMENT_CONFIRMED: { title: "Payment confirmed" },
  PAYMENT_REVIEW_APPROVED: { title: "Payment confirmed" },
  PAYMENT_REVIEW_REQUIRED: { title: "Payment under review", detail: "ANAN is checking this payment before it is confirmed." },
  MFS_PAYMENT_REJECTED: { title: "Payment not confirmed", detail: "The mobile-money payment was not confirmed." },
  CUSTOMER_CANCELLED: { title: "Order cancelled by you" },
  ORDER_CANCELLED_UNPAID: { title: "Order cancelled" },
  ORDER_CANCELLED_PAYMENT_EXPIRED: { title: "Order cancelled — payment window expired" },
  SELLER_ORDER_CANCELLED: { title: "Seller cancelled the order" },
  SELLER_ORDER_REJECTED: { title: "Seller rejected the order" },
  SELLER_ORDER_ACCEPTANCE_TIMEOUT: { title: "Seller did not accept in time" },
  SELLER_ORDER_ACCEPTED: { title: "Seller accepted the order" },
  PARCEL_READY_FOR_PICKUP: { title: "Parcel ready for pickup" },
  COURIER_BOOKED: { title: "Courier booked" },
  COURIER_TRACKING_UPDATED: { title: "Courier tracking updated" },
  COURIER_SHIPMENT_STATUS_UPDATED: { title: "Shipment status updated" },
  COURIER_BOOKING_CANCELLED: { title: "Courier booking cancelled" },
  RIDER_ASSIGNED: { title: "Delivery rider assigned" },
  MANUAL_DELIVERY: { title: "Order delivered" },
  DELIVERY_FAILED: { title: "Delivery failed" },
  DELIVERY_RETRY_REQUESTED: { title: "Delivery retry requested" },
  RETRY_REQUESTED: { title: "Delivery retry requested" },
  CUSTOMER_RETURN_REQUESTED: { title: "Return requested" },
  SELLER_RETURN_APPROVED: { title: "Seller approved the return" },
  SELLER_RETURN_REJECTED: { title: "Seller rejected the return" },
  ADMIN_RETURN_APPROVE: { title: "ANAN approved the return" },
  ADMIN_RETURN_REJECT: { title: "ANAN rejected the return" },
  ADMIN_RETURN_ITEM_RECEIVED: { title: "Returned item received" },
  ADMIN_RETURN_REFUNDED: { title: "Refund recorded" },
  ADMIN_RETURN_GATEWAY_REFUND: { title: "Refund update" },
  REFUNDED: { title: "Refund recorded" },
};

function timelineRule(eventType: string): TimelineRule | null {
  const rule = TIMELINE_RULES[eventType];
  if (rule) return rule;
  // Rider status updates are written as RIDER_<STATUS> with a curated note.
  if (eventType.startsWith("RIDER_")) return { title: "Delivery update" };
  return null;
}

function historyActor(actorRole: string): OrderHistoryEntry["actor"] {
  if (actorRole === "CUSTOMER") return "You";
  if (actorRole === "SELLER") return "Seller";
  if (actorRole === "ADMIN" || actorRole === "STAFF") return "ANAN";
  return "System";
}

function cleanNote(note: string | null | undefined): string | null {
  if (typeof note !== "string") return null;
  const cleaned = note.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > ORDER_HISTORY_NOTE_MAX_LENGTH ? `${cleaned.slice(0, ORDER_HISTORY_NOTE_MAX_LENGTH - 1)}…` : cleaned;
}

/**
 * Customer-safe timeline, newest first. Unknown event types are dropped on
 * purpose: a new internal event must be allow-listed before customers see it.
 * When the order's own placement time is passed, it is shown once even if no
 * ORDER_PLACED OrderEvent row exists (physical checkout records placement on
 * the order and in the outbox, not in OrderEvent).
 */
export function buildOrderHistory(
  events: OrderHistoryEventRow[],
  order?: { id: string; createdAt: Date },
): OrderHistoryEntry[] {
  const entries = events
    .flatMap((event) => {
      const rule = timelineRule(event.eventType);
      if (!rule) return [];
      const detail =
        rule.detail === "none"
          ? null
          : typeof rule.detail === "string"
            ? rule.detail
            : cleanNote(event.note);
      return [
        {
          id: event.id,
          type: event.eventType,
          title: rule.title,
          detail,
          at: event.createdAt.toISOString(),
          actor: historyActor(event.actorRole),
        },
      ];
    });

  if (order) {
    const hasPlaced = entries.some((entry) => entry.type === "ORDER_PLACED" || entry.type === "ORDER_CREATED");
    if (!hasPlaced) {
      entries.push({
        id: `order:${order.id}:placed`,
        type: "ORDER_PLACED",
        title: "Order placed",
        detail: null,
        at: order.createdAt.toISOString(),
        actor: "You",
      });
    }
  }

  return entries.sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1));
}
