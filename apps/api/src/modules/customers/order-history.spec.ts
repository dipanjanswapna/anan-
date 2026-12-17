/**
 * Customer order history: query parsing, ownership-scoped filters, tab counts,
 * stable sorting and the customer-safe timeline built from OrderEvent rows.
 */
import { BadRequestException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
  ORDER_HISTORY_DEFAULT_LIMIT,
  ORDER_HISTORY_MAX_LIMIT,
  buildOrderHistory,
  buildOrderHistoryCounts,
  orderHistoryOrderBy,
  orderHistoryWhere,
  parseOrderHistoryQuery,
} from "./order-history";
import { CustomerCommerceService } from "./customer-commerce.service";

describe("order history query parsing", () => {
  it("uses safe defaults when no filters are sent", () => {
    const result = parseOrderHistoryQuery({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query).toEqual({
      page: 1,
      limit: ORDER_HISTORY_DEFAULT_LIMIT,
      skip: 0,
      status: "ALL",
      search: "",
      sort: "newest",
      from: null,
      to: null,
    });
  });

  it("parses page, limit, status, search, sort and date filters", () => {
    const result = parseOrderHistoryQuery({
      page: "3",
      limit: "50",
      status: "on_the_way",
      search: "  anan tee  ",
      sort: "oldest",
      from: "2026-01-01",
      to: "2026-01-31",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.page).toBe(3);
    expect(result.query.limit).toBe(50);
    expect(result.query.skip).toBe(100);
    expect(result.query.status).toBe("ON_THE_WAY");
    expect(result.query.search).toBe("anan tee");
    expect(result.query.sort).toBe("oldest");
    expect(result.query.from?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(result.query.to?.toISOString()).toBe("2026-01-31T23:59:59.999Z");
  });

  it("accepts full ISO timestamps and the total_desc sort", () => {
    const result = parseOrderHistoryQuery({
      sort: "total_desc",
      from: "2026-01-01T10:00:00.000Z",
      to: "2026-01-02T10:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.sort).toBe("total_desc");
    expect(result.query.from?.toISOString()).toBe("2026-01-01T10:00:00.000Z");
    expect(result.query.to?.toISOString()).toBe("2026-01-02T10:00:00.000Z");
  });

  it.each([
    [{ page: "0" }, "page"],
    [{ page: "abc" }, "page"],
    [{ limit: "0" }, "limit"],
    [{ limit: String(ORDER_HISTORY_MAX_LIMIT + 1) }, "limit"],
    [{ status: "LOST" }, "status"],
    [{ sort: "price" }, "sort"],
    [{ from: "not-a-date" }, "from"],
    [{ to: "2026-02-30" }, "to"],
    [{ search: "x".repeat(101) }, "search"],
    [{ search: "bad\nline" }, "search"],
    [{ from: "2026-02-01", to: "2026-01-01" }, "from"],
  ])("rejects invalid filter %j", (raw, field) => {
    const result = parseOrderHistoryQuery(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message.toLowerCase()).toContain(field);
  });

  it("ignores non-string query values instead of trusting arrays or objects", () => {
    const result = parseOrderHistoryQuery({ status: ["DELIVERED"], page: { a: 1 }, search: ["a"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.status).toBe("ALL");
    expect(result.query.page).toBe(1);
    expect(result.query.search).toBe("");
  });
});

describe("order history scope and filters", () => {
  it("always scopes the query to the signed-in customer", () => {
    const where = orderHistoryWhere("user-1", { status: "ALL", search: "", from: null, to: null });
    expect(JSON.stringify(where)).toContain('"userId":"user-1"');
  });

  it("maps each status tab to the right condition", () => {
    const onTheWay = JSON.stringify(orderHistoryWhere("u", { status: "ON_THE_WAY", search: "", from: null, to: null }));
    for (const status of ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE", "PROCESSING", "SHIPPED"]) {
      expect(onTheWay).toContain(status);
    }
    expect(JSON.stringify(orderHistoryWhere("u", { status: "DELIVERED", search: "", from: null, to: null }))).toContain('"status":"DELIVERED"');
    expect(JSON.stringify(orderHistoryWhere("u", { status: "CANCELLED", search: "", from: null, to: null }))).toContain('"status":"CANCELLED"');
    const returned = orderHistoryWhere("u", { status: "RETURNED", search: "", from: null, to: null });
    expect(JSON.stringify(returned)).toContain("returnRequest");
    expect(JSON.stringify(returned)).toContain("isNot\":null");
  });

  it("searches order id, store name and product names case-insensitively", () => {
    const where = JSON.stringify(orderHistoryWhere("u", { status: "ALL", search: "kurti", from: null, to: null }));
    expect(where).toContain('"contains":"kurti"');
    expect(where).toContain("insensitive");
    expect(where).toContain("storeName");
    expect(where).toContain("productNameEn");
    expect(where).toContain("productNameBn");
  });

  it("applies the from/to range on createdAt", () => {
    const from = new Date("2026-01-01T00:00:00.000Z");
    const to = new Date("2026-01-31T23:59:59.999Z");
    const where = JSON.stringify(orderHistoryWhere("u", { status: "ALL", search: "", from, to }));
    expect(where).toContain("createdAt");
    expect(where).toContain("2026-01-01T00:00:00.000Z");
    expect(where).toContain("2026-01-31T23:59:59.999Z");
  });

  it("orders deterministically for latest, oldest and highest total", () => {
    expect(orderHistoryOrderBy("newest")).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(orderHistoryOrderBy("oldest")).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
    expect(orderHistoryOrderBy("total_desc")).toEqual([{ totalPaisa: "desc" }, { createdAt: "desc" }, { id: "desc" }]);
  });

  it("builds tab counts from grouped statuses plus the returned count", () => {
    const counts = buildOrderHistoryCounts(
      [
        { status: "DELIVERED", count: 3 },
        { status: "SHIPPED", count: 2 },
        { status: "PENDING_SELLER_ACCEPTANCE", count: 1 },
        { status: "CANCELLED", count: 4 },
      ],
      2,
    );
    expect(counts).toEqual({ all: 10, onTheWay: 3, delivered: 3, cancelled: 4, returned: 2 });
  });
});

describe("customer-safe order history timeline", () => {
  const at = (iso: string) => new Date(iso);
  const events = [
    { id: "e1", eventType: "ORDER_PLACED", note: "Order placed.", actorRole: "CUSTOMER", createdAt: at("2026-01-01T10:00:00.000Z") },
    { id: "e2", eventType: "PAYMENT_REVIEW_REQUIRED", note: "Gateway flagged risky card sk_test.", actorRole: "System", createdAt: at("2026-01-01T10:01:00.000Z") },
    { id: "e3", eventType: "SELLER_ORDER_ACCEPTED", note: "Seller accepted the order.", actorRole: "SELLER", createdAt: at("2026-01-01T11:00:00.000Z") },
    { id: "e4", eventType: "COD_SETTLED", note: "Internal settlement reference 123", actorRole: "ADMIN", createdAt: at("2026-01-02T10:00:00.000Z") },
    { id: "e5", eventType: "COD_AMOUNT_MISMATCH", note: "Internal mismatch", actorRole: "SYSTEM", createdAt: at("2026-01-02T10:05:00.000Z") },
    { id: "e6", eventType: "SOME_FUTURE_INTERNAL_EVENT", note: "secret", actorRole: "ADMIN", createdAt: at("2026-01-02T10:10:00.000Z") },
    { id: "e7", eventType: "CUSTOMER_CANCELLED", note: "Customer cancelled before seller acceptance.", actorRole: "CUSTOMER", createdAt: at("2026-01-03T09:00:00.000Z") },
  ];

  it("keeps customer-relevant events, newest first, and drops internal ones", () => {
    const history = buildOrderHistory(events);
    expect(history.map((entry) => entry.type)).toEqual([
      "CUSTOMER_CANCELLED",
      "SELLER_ORDER_ACCEPTED",
      "PAYMENT_REVIEW_REQUIRED",
      "ORDER_PLACED",
    ]);
    expect(history.map((entry) => entry.id)).toEqual(["e7", "e3", "e2", "e1"]);
  });

  it("maps titles and actor labels for the customer", () => {
    const history = buildOrderHistory(events);
    const byId = Object.fromEntries(history.map((entry) => [entry.id, entry]));
    expect(byId.e1.title).toBe("Order placed");
    expect(byId.e1.actor).toBe("You");
    expect(byId.e3.title).toBe("Seller accepted the order");
    expect(byId.e3.actor).toBe("Seller");
    expect(byId.e7.actor).toBe("You");
    expect(byId.e2.title).toBe("Payment under review");
    expect(byId.e2.detail).not.toContain("risky");
    expect(byId.e2.detail).not.toContain("sk_test");
    expect(byId.e1.at).toBe("2026-01-01T10:00:00.000Z");
  });

  it("handles rider events and missing notes without inventing text", () => {
    const history = buildOrderHistory([
      { id: "r1", eventType: "RIDER_OUT_FOR_DELIVERY", note: null, actorRole: "STAFF", createdAt: at("2026-01-01T12:00:00.000Z") },
      { id: "r2", eventType: "ADMIN_RETURN_REFUNDED", note: "Refund recorded.", actorRole: "ADMIN", createdAt: at("2026-01-01T13:00:00.000Z") },
      { id: "r3", eventType: "SELLER_RETURN_APPROVED", note: null, actorRole: "SELLER", createdAt: at("2026-01-01T14:00:00.000Z") },
    ]);
    const byId = Object.fromEntries(history.map((entry) => [entry.id, entry]));
    expect(byId.r1.title).toBe("Delivery update");
    expect(byId.r1.detail).toBeNull();
    expect(byId.r1.actor).toBe("ANAN");
    expect(byId.r2.title).toBe("Refund recorded");
    expect(byId.r3.title).toBe("Seller approved the return");
    expect(byId.r3.detail).toBeNull();
  });

  it("shows the order placement from the order record when no placement event exists, once", () => {
    const created = at("2026-02-01T08:00:00.000Z");
    expect(buildOrderHistory([], { id: "order-9", createdAt: created })).toEqual([
      { id: "order:order-9:placed", type: "ORDER_PLACED", title: "Order placed", detail: null, at: "2026-02-01T08:00:00.000Z", actor: "You" },
    ]);
    const withEvent = buildOrderHistory(
      [{ id: "e1", eventType: "ORDER_PLACED", note: "Placed.", actorRole: "CUSTOMER", createdAt: created }],
      { id: "order-9", createdAt: created },
    );
    expect(withEvent).toHaveLength(1);
    expect(withEvent[0].id).toBe("e1");
  });
});

const AUTH = "Bearer " + "x".repeat(40);

function makeService(overrides: {
  orders?: unknown[];
  total?: number;
  grouped?: Array<{ status: string; _count: { _all: number } }>;
  returnedCount?: number;
  detail?: unknown;
} = {}) {
  let countCalls = 0;
  const orderFindMany = jest.fn(async (_args: unknown) => overrides.orders ?? []);
  // The service runs two counts: the selected page total first, then the returned tab count.
  const orderCount = jest.fn(async (_args: unknown) => (countCalls++ === 0 ? overrides.total ?? 0 : overrides.returnedCount ?? 0));
  const orderGroupBy = jest.fn(async (_args: unknown) => overrides.grouped ?? []);
  const orderFindFirst = jest.fn(async (_args: unknown) => overrides.detail ?? null);
  const prisma = {
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "sess-1", userId: "user-1" })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    order: {
      findMany: orderFindMany,
      count: orderCount,
      groupBy: orderGroupBy,
      findFirst: orderFindFirst,
    },
    gatewayRefund: { findMany: jest.fn(async () => []) },
  };
  const service = new CustomerCommerceService(prisma as never, {} as never, {} as never);
  return { service, prisma, orderFindMany, orderCount, orderGroupBy, orderFindFirst };
}

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    userId: "user-1",
    status: "DELIVERED",
    paymentMethod: "CASH_ON_DELIVERY",
    paymentStatus: "PAID",
    subtotalPaisa: 10000n,
    discountPaisa: 0n,
    deliveryFeePaisa: 0n,
    totalPaisa: 10000n,
    createdAt: new Date("2026-01-01T10:00:00.000Z"),
    addressSnapshot: {},
    sellerOrders: [],
    events: [],
    ...overrides,
  };
}

describe("CustomerCommerceService order history", () => {
  it("refuses an unauthenticated list request", async () => {
    const { service } = makeService();
    await expect(service.listOrders(undefined, {})).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("returns 400 for an invalid status filter instead of ignoring it", async () => {
    const { service } = makeService();
    await expect(service.listOrders(AUTH, { status: "LOST" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("queries only the customer's orders with server-side filters, paging and counts", async () => {
    const { service, orderFindMany, orderCount, orderGroupBy } = makeService({
      orders: [orderRow()],
      total: 25,
      grouped: [
        { status: "DELIVERED", _count: { _all: 20 } },
        { status: "SHIPPED", _count: { _all: 5 } },
      ],
      returnedCount: 1,
    });
    const result = await service.listOrders(AUTH, {
      page: "2",
      limit: "10",
      status: "ON_THE_WAY",
      search: "kurti",
      sort: "oldest",
      from: "2026-01-01",
    });
    expect(result.orders).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3, hasMore: true });
    expect(result.counts).toEqual({ all: 25, onTheWay: 5, delivered: 20, cancelled: 0, returned: 1 });

    const args = orderFindMany.mock.calls[0][0] as unknown as {
      where: unknown;
      skip: number;
      take: number;
      orderBy: unknown;
    };
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
    const where = JSON.stringify(args.where);
    expect(where).toContain('"userId":"user-1"');
    expect(where).toContain('"contains":"kurti"');
    expect(where).toContain('"status":{"in"');
    expect(where).toContain("2026-01-01T00:00:00.000Z");

    // counts ignore the status tab so every tab shows its own total
    expect(JSON.stringify(orderGroupBy.mock.calls[0][0])).not.toContain('"status":{"in"');
    expect(orderCount).toHaveBeenCalledTimes(2);
  });

  it("returns the customer-safe history on order detail and no raw events", async () => {
    const { service, orderFindFirst } = makeService({
      detail: orderRow({
        events: [
          { id: "ev1", eventType: "ORDER_PLACED", note: "Order placed.", actorRole: "CUSTOMER", createdAt: new Date("2026-01-01T10:00:00.000Z") },
          { id: "ev2", eventType: "COD_SETTLED", note: "internal", actorRole: "ADMIN", createdAt: new Date("2026-01-02T10:00:00.000Z") },
        ],
      }),
    });
    const result = await service.getOrder(AUTH, "order-1");
    expect((orderFindFirst.mock.calls[0][0] as { where: unknown }).where).toEqual({ id: "order-1", userId: "user-1" });
    expect(result.order.history).toEqual([
      { id: "ev1", type: "ORDER_PLACED", title: "Order placed", detail: "Order placed.", at: "2026-01-01T10:00:00.000Z", actor: "You" },
    ]);
    expect((result.order as Record<string, unknown>).events).toBeUndefined();
  });

  it("does not expose another customer's order", async () => {
    const { service } = makeService({ detail: null });
    await expect(service.getOrder(AUTH, "someone-elses-order")).rejects.toBeInstanceOf(NotFoundException);
  });
});
