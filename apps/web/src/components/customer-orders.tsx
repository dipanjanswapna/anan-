"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, LoaderCircle, MessageCircle, Package, PackageCheck, RotateCcw, Search, Truck, X } from "lucide-react";
import { formatDate, formatTaka, prettyStatus } from "@/lib/format";
import { confirmAction } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";
import { methodLabel } from "@/lib/commerce-policy";
import { paymentLabel } from "@/lib/payment-label";
import {
  ORDER_HISTORY_PERIODS,
  ORDER_HISTORY_SORTS,
  ORDER_HISTORY_STATUS_TABS,
  hasActiveOrderHistoryFilters,
  orderHistoryQuery,
  orderHistoryRange,
  type OrderHistoryCounts,
  type OrderHistoryPagination,
  type OrderHistoryPeriod,
  type OrderHistorySort,
  type OrderHistoryStatus,
} from "@/lib/order-history";

type Order = {
  id: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  totalPaisa: string;
  createdAt: string;
  sellerOrders: Array<{
    id: string;
    status: string;
    storeName?: string | null;
    subtotalPaisa: string;
    items: Array<{
      id: string;
      productId: string;
      productNameEn: string;
      productNameBn?: string | null;
      productSlug: string;
      quantity: number;
      variantColorName?: string | null;
      variantSize?: string | null;
      variantSku?: string | null;
      image?: { url: string | null; altText: string } | null;
    }>;
  }>;
};

type OrdersResponse = {
  orders: Order[];
  pagination: OrderHistoryPagination;
  counts: OrderHistoryCounts;
};

const tone = (status: string) => {
  if (status === "DELIVERED" || status === "PARTIALLY_COMPLETED") return "bg-emerald-50 text-emerald-700";
  if (status === "CANCELLED") return "bg-rose-50 text-rose-700";
  if (status === "SHIPPED" || status === "PARTIALLY_SHIPPED") return "bg-sky-50 text-sky-700";
  if (status === "PROCESSING" || status === "PENDING_SELLER_ACCEPTANCE") return "bg-[#fff4e8] text-[#b35c1e]";
  if (status === "PENDING_ADMIN_CONFIRMATION") return "bg-[#f0f0f2] text-[#535766]";
  return "bg-[#f3eefb] text-brand-700";
};

const selectClass =
  "h-10 rounded-[4px] border border-[#D4D5D9] bg-white px-2.5 text-[11px] font-semibold text-[#282C3F] focus:border-[#FF3F6C] focus:outline-none";

export function CustomerOrders() {
  const [status, setStatus] = useState<OrderHistoryStatus>("ALL");
  const [period, setPeriod] = useState<OrderHistoryPeriod>("ALL");
  const [sort, setSort] = useState<OrderHistorySort>("newest");
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<OrdersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyOrder, setBusyOrder] = useState("");
  const [cancelQty, setCancelQty] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  // Debounce typing so each keystroke does not hit the API.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const timer = setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const query = orderHistoryQuery({ status, search, period, sort, page });
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const response = await fetch(`/api/account/me/orders${query ? `?${query}` : ""}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          window.location.assign("/login?next=/orders");
          return;
        }
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || "Unable to load your orders.");
        if (!active) return;
        setData({
          orders: payload.orders ?? [],
          pagination: payload.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0, hasMore: false },
          counts: payload.counts ?? { all: 0, onTheWay: 0, delivered: 0, cancelled: 0, returned: 0 },
        });
      } catch (cause) {
        if (!active || (cause instanceof Error && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : "Unable to load your orders.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [status, search, period, sort, page, reload]);

  async function cancelOrder(orderId: string, sellerOrderId?: string) {
    const partial = Boolean(sellerOrderId);
    if (!(await confirmAction({ title: partial ? "Cancel this store's items?" : "Cancel this order?", message: partial ? "Only this seller's items are cancelled. Other stores in the order stay unchanged and reserved stock is released." : "Reserved stock will be released.", confirmLabel: partial ? "Cancel store items" : "Cancel order", danger: true }))) return;
    const busyKey = sellerOrderId ? `${orderId}:${sellerOrderId}` : orderId;
    setBusyOrder(busyKey);
    setError("");
    try {
      const response = await fetch(`/api/account/me/orders/${encodeURIComponent(orderId)}`, {
        method: "POST",
        ...(sellerOrderId ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ sellerOrderIds: [sellerOrderId] }) } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to cancel this order.");
      toast(partial ? "Store items cancelled" : "Order cancelled");
      const lastOnPage = data?.orders.length === 1;
      if (lastOnPage && page > 1) setPage((current) => current - 1);
      else setReload((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to cancel this order.");
    } finally {
      setBusyOrder("");
    }
  }

  async function cancelItem(orderId: string, item: { id: string; quantity: number; productNameEn: string }) {
    const raw = (cancelQty[item.id] ?? "1").trim();
    const quantity = Number.parseInt(raw, 10);
    if (!/^\d+$/.test(raw) || quantity < 1 || quantity > item.quantity) {
      setError(`Choose a quantity from 1 to ${item.quantity} for ${item.productNameEn}.`);
      return;
    }
    if (!(await confirmAction({ title: quantity === item.quantity ? "Cancel this item?" : `Cancel ${quantity} of ${item.quantity}?`, message: `${item.productNameEn} is removed from the order and its reserved stock is released. The rest of the order stays unchanged.`, confirmLabel: "Cancel item", danger: true }))) return;
    const busyKey = `${orderId}:${item.id}`;
    setBusyOrder(busyKey);
    setError("");
    try {
      const response = await fetch(`/api/account/me/orders/${encodeURIComponent(orderId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: [{ orderItemId: item.id, quantity }] }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to cancel this item.");
      toast(quantity === item.quantity ? "Item cancelled" : `${quantity} item${quantity === 1 ? "" : "s"} cancelled`);
      setCancelQty((current) => ({ ...current, [item.id]: "" }));
      const lastOnPage = data?.orders.length === 1;
      if (lastOnPage && page > 1) setPage((current) => current - 1);
      else setReload((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to cancel this item.");
    } finally {
      setBusyOrder("");
    }
  }

  function clearFilters() {
    setStatus("ALL");
    setPeriod("ALL");
    setSort("newest");
    setSearchInput("");
    setSearch("");
    setPage(1);
  }

  const orders = data?.orders ?? [];
  const counts = data?.counts;
  const pagination = data?.pagination;
  const range = orderHistoryRange(pagination);
  const filtersActive = hasActiveOrderHistoryFilters({ status, search, period });
  const hasAnyOrders = (counts?.all ?? 0) > 0;

  return (
    <div className="container-shell max-w-4xl py-7 sm:py-11">
      <p className="text-[10px] font-bold uppercase tracking-[.2em] text-brand-600">Your purchases</p>
      <h1 className="mt-1.5 text-[28px] font-extrabold tracking-[-1px] text-[#282C3F] sm:text-[34px]">My orders</h1>
      <p className="mt-1 text-[12.5px] text-[#8b7f9b]">
        Search your order history, filter by status or time, and open any order for its full timeline.
      </p>

      {error ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-2.5 text-[11.5px] text-rose-700">
          <span>{error}</span>
          <button type="button" onClick={() => setReload((value) => value + 1)} className="font-bold underline underline-offset-2">
            Try again
          </button>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-1.5" role="group" aria-label="Order status">
        {ORDER_HISTORY_STATUS_TABS.map((tab) => {
          const active = status === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setStatus(tab.value);
                setPage(1);
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition ${
                active
                  ? "border-[#FF3F6C] bg-[#FFF0F4] text-[#C21847]"
                  : "border-[#D4D5D9] bg-white text-[#535766] hover:border-[#FF3F6C] hover:text-[#C21847]"
              }`}
            >
              {tab.label}
              {counts ? (
                <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] tabular-nums ${active ? "bg-white text-[#C21847]" : "bg-[#F5F5F6] text-[#535766]"}`}>
                  {counts[tab.countKey]}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5F636E]" aria-hidden />
          <input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by order ID, store or item"
            aria-label="Search orders"
            maxLength={100}
            className="h-10 w-full rounded-[4px] border border-[#D4D5D9] bg-white pl-9 pr-9 text-[12px] text-[#282C3F] placeholder:text-[#8b8f9c] focus:border-[#FF3F6C] focus:outline-none"
          />
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[#5F636E] hover:bg-[#F5F5F6]"
            >
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="order-history-period">
            Time range
          </label>
          <select
            id="order-history-period"
            value={period}
            onChange={(event) => {
              setPeriod(event.target.value as OrderHistoryPeriod);
              setPage(1);
            }}
            className={`${selectClass} flex-1`}
          >
            {ORDER_HISTORY_PERIODS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="order-history-sort">
            Sort orders
          </label>
          <select
            id="order-history-sort"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as OrderHistorySort);
              setPage(1);
            }}
            className={`${selectClass} flex-1`}
          >
            {ORDER_HISTORY_SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5F636E]">
        <p role="status" aria-live="polite">
          {loading && !data
            ? "Loading your orders…"
            : range
              ? `Showing ${range.from}–${range.to} of ${range.total} order${range.total === 1 ? "" : "s"}`
              : "No orders to show"}
          {loading && data ? " · Updating…" : ""}
        </p>
        {filtersActive ? (
          <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 font-bold text-[#C21847] hover:underline">
            <RotateCcw size={12} aria-hidden /> Clear filters
          </button>
        ) : null}
      </div>

      {loading && !data ? (
        <div className="mt-4 space-y-3" aria-hidden>
          {[0, 1].map((index) => (
            <div key={index} className="h-40 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
          ))}
        </div>
      ) : !orders.length ? (
        <div className="mt-5 rounded-[4px] border border-[#EAEAEC] bg-white px-6 py-14 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-[4px] bg-[#f6f0ff] text-brand-600">
            <Package size={28} aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-extrabold text-[#2c1c44]">{hasAnyOrders ? "No orders match these filters" : "No orders yet"}</h2>
          <p className="mx-auto mt-2 max-w-sm text-[12.5px] text-[#8b7f9b]">
            {hasAnyOrders
              ? "Try a different search, status tab or time range."
              : "When you place an order, its progress will appear here."}
          </p>
          {hasAnyOrders ? (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-brand-600 px-5 text-xs font-extrabold text-white"
            >
              Clear filters
            </button>
          ) : (
            <Link href="/products" className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-brand-600 px-5 text-xs font-extrabold text-white">
              Explore products <ArrowRight size={14} aria-hidden />
            </Link>
          )}
        </div>
      ) : (
        <div className={`mt-4 space-y-3 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          {orders.map((order) => {
            const itemCount = order.sellerOrders.reduce((sum, seller) => sum + seller.items.length, 0);
            const canCancel =
              ["PENDING_ADMIN_CONFIRMATION", "PENDING_SELLER_ACCEPTANCE"].includes(order.status) &&
              order.sellerOrders.every((seller) => ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"].includes(seller.status));
            return (
              <article key={order.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[9.5px] font-bold uppercase tracking-[.12em] text-[#5F636E]">Order reference</p>
                    <p className="mt-0.5 truncate text-[12px] font-bold tracking-wide text-[#282C3F]">{order.id}</p>
                    <p className="mt-1 text-[10.5px] text-[#5F636E]">
                      Placed {formatDate(order.createdAt)} · {itemCount} item{itemCount === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span className={`rounded-full px-2.5 py-1 text-[9.5px] font-extrabold ${tone(order.status)}`}>{prettyStatus(order.status)}</span>
                    <span className="text-[15px] font-extrabold text-[#282C3F]">{formatTaka(order.totalPaisa)}</span>
                    <span className="text-[9.5px] text-[#5F636E]">
                      {methodLabel(order.paymentMethod)} ·{" "}
                      {order.paymentMethod === "CASH_ON_DELIVERY" && order.paymentStatus !== "PAID"
                        ? `Cash due ${formatTaka(order.totalPaisa)}`
                        : paymentLabel(order.paymentMethod, order.paymentStatus)}
                    </span>
                  </div>
                </div>

                <div className="mt-3 space-y-3 border-t border-[#f4f0f9] pt-3">
                  {order.sellerOrders.map((seller) => (
                    <div key={seller.id}>
                      <p className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.06em] text-[#8b7f9b]">
                        {seller.status === "DELIVERED" ? <PackageCheck size={12} aria-hidden /> : <Truck size={12} aria-hidden />}
                        {seller.storeName ?? "ANAN seller"} · {prettyStatus(seller.status)}
                        {order.sellerOrders.length > 1 && ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"].includes(seller.status) ? (
                          <button
                            type="button"
                            onClick={() => void cancelOrder(order.id, seller.id)}
                            disabled={busyOrder === `${order.id}:${seller.id}`}
                            className="ml-1 rounded-full border border-[#f0d6de] px-2 py-0.5 text-[9px] font-bold normal-case tracking-normal text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            {busyOrder === `${order.id}:${seller.id}` ? "Cancelling…" : "Cancel this store only"}
                          </button>
                        ) : null}
                      </p>
                      <ul className="mt-1.5 space-y-1.5">
                        {seller.items.map((item) => (
                          <li key={item.id} className="flex items-center gap-2.5">
                            <span className="grid h-[42px] w-[34px] shrink-0 place-items-center overflow-hidden rounded-[2px] bg-[#F5F5F6]">
                              {item.image?.url ? (
                                <img src={item.image.url} alt={item.image.altText} className="h-full w-full object-cover" loading="lazy" />
                              ) : (
                                <Package size={14} className="text-[#BFC0C6]" aria-hidden />
                              )}
                            </span>
                            <span className="min-w-0 flex-1 text-[11.5px] text-[#655873]">
                              {item.productNameEn}
                              {item.variantColorName || item.variantSize ? (
                                <span className="text-[#8b8f9c]">
                                  {" "}
                                  · {[item.variantColorName, item.variantSize ? `Size ${item.variantSize}` : null].filter(Boolean).join(" / ")}
                                </span>
                              ) : null}
                              <span className="text-[#8b8f9c]"> × {item.quantity}</span>
                            </span>
                            {["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"].includes(seller.status) ? (
                              <span className="flex shrink-0 items-center gap-1">
                                {item.quantity > 1 ? (
                                  <input
                                    aria-label={`Quantity of ${item.productNameEn} to cancel`}
                                    value={cancelQty[item.id] ?? "1"}
                                    onChange={(event) => setCancelQty((current) => ({ ...current, [item.id]: event.target.value.replace(/[^0-9]/g, "") }))}
                                    inputMode="numeric"
                                    maxLength={3}
                                    className="h-6 w-10 rounded-[4px] border border-[#D4D5D9] px-1.5 text-[10px] text-[#282C3F] focus:border-[#FF3F6C] focus:outline-none"
                                  />
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => void cancelItem(order.id, item)}
                                  disabled={busyOrder === `${order.id}:${item.id}`}
                                  className="rounded-full border border-[#f0d6de] px-2 py-0.5 text-[9px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                >
                                  {busyOrder === `${order.id}:${item.id}` ? "Cancelling…" : item.quantity > 1 ? "Cancel qty" : "Cancel item"}
                                </button>
                              </span>
                            ) : null}
                            <Link
                              href={`/chat?product=${encodeURIComponent(item.productId)}&order=${encodeURIComponent(order.id)}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#EAEAEC] px-2 py-1 text-[9.5px] font-bold text-[#655873] transition hover:border-[#FF3F6C] hover:text-[#C21847]"
                            >
                              <MessageCircle size={10} aria-hidden /> Chat
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Link
                    href={`/orders/${order.id}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-[11px] font-extrabold text-white hover:bg-brand-700"
                  >
                    Track order <ArrowRight size={12} aria-hidden />
                  </Link>
                  {canCancel ? (
                    <button
                      type="button"
                      onClick={() => void cancelOrder(order.id)}
                      disabled={busyOrder === order.id}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#f0d6de] px-3.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      {busyOrder === order.id ? <LoaderCircle size={12} className="animate-spin" aria-hidden /> : null}
                      {busyOrder === order.id ? "Cancelling…" : "Cancel order"}
                    </button>
                  ) : null}
                  {!canCancel && ["PENDING_SELLER_ACCEPTANCE", "PROCESSING", "PARTIALLY_SHIPPED", "PARTIALLY_COMPLETED"].includes(order.status) ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f6f2fa] px-3 py-2 text-[10.5px] font-semibold text-[#655873]">
                      {order.sellerOrders.some((seller) => ["AWAITING_ADMIN_CONFIRMATION", "PENDING_ACCEPTANCE"].includes(seller.status))
                        ? "One store already accepted. You can still cancel a store that has not accepted yet."
                        : "The seller accepted this order. Only the seller can cancel it now."}
                    </span>
                  ) : null}
                  <Link href="/help#returns" className="ml-auto text-[10.5px] font-bold text-[#8b7f9b] hover:text-brand-700">
                    Return policy
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {pagination && pagination.total > 0 ? (
        <nav className="mt-5 flex items-center justify-between gap-3" aria-label="Order history pages">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || loading}
            className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[11px] font-bold text-[#282C3F] disabled:opacity-40"
          >
            <ChevronLeft size={14} aria-hidden /> Previous
          </button>
          <span className="text-[11px] text-[#5F636E]">
            Page {pagination.page} of {Math.max(1, pagination.totalPages)}
          </span>
          <button
            type="button"
            onClick={() => setPage((current) => current + 1)}
            disabled={!pagination.hasMore || loading}
            className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[11px] font-bold text-[#282C3F] disabled:opacity-40"
          >
            Next <ChevronRight size={14} aria-hidden />
          </button>
        </nav>
      ) : null}
    </div>
  );
}
