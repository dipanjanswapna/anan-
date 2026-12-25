"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Ban, Check, Clock3, FileText, LoaderCircle, MapPin, Package, Phone, RefreshCw, Search, Truck, X,
} from "lucide-react";
import { confirmAction } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";

type Status =
  | "PENDING_ACCEPTANCE"
  | "ACCEPTED"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "REJECTED"
  | "CANCELLED";

type SellerOrder = {
  id: string;
  status: Status;
  subtotalPaisa: string;
  createdAt: string;
  acceptanceDeadlineAt: string | null;
  parcelReadyAt: string | null;
  rejectionReason: string | null;
  order: {
    id: string;
    createdAt: string;
    status: string;
    customerPhone: string | null;
    addressSnapshot: {
      recipientName?: string;
      phone?: string;
      district?: string;
      upazila?: string;
      addressLine?: string;
    } | null;
  };
  shipment: {
    id: string;
    courierName: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
    status: string | null;
    providerStatus: string | null;
  } | null;
  items: Array<{
    id: string;
    productNameEn: string;
    quantity: number;
    lineTotalPaisa: string;
    variantColorName: string | null;
    variantSize: string | null;
    variantSku: string | null;
  }>;
};

type Payload = {
  orders: SellerOrder[];
  counts: Record<string, number>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

type Courier = { provider: string; label: string; enabled: boolean; ready: boolean };
type PickupOption = { id: string; label: string; isDefault: boolean; isActive?: boolean; verificationStatus?: string; addressLine: string; district: string | null };

const filters: Array<{ value: string; label: string }> = [
  { value: "ALL", label: "All orders" },
  { value: "PENDING_ACCEPTANCE", label: "Awaiting you" },
  { value: "ACCEPTED", label: "To pack" },
  { value: "PROCESSING", label: "Packing" },
  { value: "SHIPPED", label: "Shipped" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
];

const statusTone: Record<string, string> = {
  PENDING_ACCEPTANCE: "bg-[#FFF6E5] text-[#A4680A]",
  ACCEPTED: "bg-[#EAF4FF] text-[#1C64A8]",
  PROCESSING: "bg-[#EAF4FF] text-[#1C64A8]",
  SHIPPED: "bg-[#EEEBFF] text-[#5B45B8]",
  DELIVERED: "bg-[#E8F8EE] text-[#1F7A46]",
  REJECTED: "bg-[#FFEDEF] text-[#B0243F]",
  CANCELLED: "bg-[#F2F3F6] text-[#6B7183]",
};

const statusLabel: Record<string, string> = {
  PENDING_ACCEPTANCE: "Awaiting acceptance",
  ACCEPTED: "Accepted",
  PROCESSING: "Packing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

function money(value: string) {
  const paisa = BigInt(value);
  const whole = new Intl.NumberFormat("en-BD").format(paisa / 100n);
  const fraction = (paisa % 100n).toString().padStart(2, "0");
  return `৳${whole}.${fraction}`;
}

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (response.status === 401) {
    window.location.assign("/seller/login");
    throw new Error("Please sign in as a seller.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

export function SellerOrders() {
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [pickupChoices, setPickupChoices] = useState<Record<string, string>>({});
  const [pickupOptions, setPickupOptions] = useState<PickupOption[]>([]);
  const [parcels, setParcels] = useState<Record<string, { weightGrams?: string; lengthCm?: string; widthCm?: string; heightCm?: string }>>({});
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (status: string, term: string, at: number) => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams();
      if (status !== "ALL") query.set("status", status);
      if (term.trim()) query.set("search", term.trim());
      if (at > 1) query.set("page", String(at));
      const data = (await api(`/api/seller/orders${query.toString() ? `?${query}` : ""}`)) as Payload;
      setPayload(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter, search, page);
  }, [filter, page, load, search]);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/seller/delivery/couriers", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        setCouriers(Array.isArray(data.couriers) ? data.couriers : []);
      } catch {
        // The courier list is optional; the rest of the page still works.
      }
      try {
        const response = await fetch("/api/seller/delivery/pickup-addresses", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        setPickupOptions(Array.isArray(data.pickups) ? data.pickups : []);
      } catch {
        // Pickup list is optional; the server still applies the default pickup.
      }
    })();
  }, []);

  const refresh = () => load(filter, search, page);

  async function act(order: SellerOrder, kind: "accept" | "reject" | "cancel") {
    const reason = (reasons[order.id] ?? "").trim();
    if (kind !== "accept" && !reason) {
      toast(kind === "reject" ? "Write a reason for rejecting this order." : "Write a reason for cancelling this order.", "error");
      return;
    }
    if (kind === "cancel" && !(await confirmAction({ title: "Cancel this order?", message: "Stock goes back to your listing. This cannot be undone.", confirmLabel: "Cancel order", danger: true }))) {
      return;
    }
    setBusy(`${kind}:${order.id}`);
    try {
      const data = await api(`/api/seller/orders/${order.id}/${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(kind === "accept" ? {} : { reason }),
      });
      toast(data.message || "Order updated.");
      setReasons((current) => ({ ...current, [order.id]: "" }));
      await refresh();
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Order update failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function ready(order: SellerOrder) {
    const raw = parcels[order.id] ?? {};
    const numberOrUndefined = (value?: string) => {
      if (!value || !value.trim()) return undefined;
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : undefined;
    };
    setBusy(`ready:${order.id}`);
    try {
      const data = await api(`/api/seller/orders/${order.id}/ready`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          weightGrams: numberOrUndefined(raw.weightGrams),
          lengthCm: numberOrUndefined(raw.lengthCm),
          widthCm: numberOrUndefined(raw.widthCm),
          heightCm: numberOrUndefined(raw.heightCm),
        }),
      });
      toast(data.message || "Parcel is ready for pickup.");
      await refresh();
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Unable to mark the parcel ready.", "error");
    } finally {
      setBusy("");
    }
  }

  async function book(order: SellerOrder) {
    const provider = choices[order.id] || couriers.find((courier) => courier.enabled && courier.ready)?.provider || "";
    if (!order.parcelReadyAt) {
      toast("Mark the parcel ready for pickup before booking a courier.", "error");
      return;
    }
    if (!provider) {
      toast("No courier is available. Connect your own courier account under Delivery.", "error");
      return;
    }
    setBusy(`book:${order.id}`);
    try {
      const pickupAddressId = pickupChoices[order.id] || "";
      const data = await api(`/api/seller/delivery/orders/${order.id}/book`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, ...(pickupAddressId ? { pickupAddressId } : {}) }),
      });
      toast(data.message ?? "Parcel booked.");
      await refresh();
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Delivery booking failed.", "error");
    } finally {
      setBusy("");
    }
  }

  async function refreshDelivery(order: SellerOrder) {
    setBusy(`refresh:${order.id}`);
    try {
      const data = await api(`/api/seller/delivery/orders/${order.id}/refresh-status`, { method: "POST" });
      toast(data.message ?? "Status refreshed.");
      await refresh();
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Status refresh failed.", "error");
    } finally {
      setBusy("");
    }
  }

  const orders = payload?.orders ?? [];
  const counts = payload?.counts ?? {};
  const pagination = payload?.pagination;

  return (
    <div className="min-w-0 space-y-6">
      <header className="rounded-[4px] border border-[#DDF3E4] bg-[linear-gradient(120deg,#F1FBF4_0%,#F0F8FF_52%,#F4F1FF_100%)] p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[9.5px] font-bold uppercase tracking-[.2em] text-[#2F8A5B]">Orders</p>
            <h1 className="mt-2 text-[25px] font-extrabold leading-tight tracking-[-.02em] text-[#22303F] sm:text-[29px]">
              Manage your orders
            </h1>
            <p className="mt-2 max-w-2xl text-[12px] leading-5 text-[#5C6875]">
              Accept or cancel each order, pack the parcel, then book a courier. Accept within 24 hours so the order does not expire.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#CFE9DA] bg-white/80 px-4 text-[11.5px] font-bold text-[#2F7A56] transition hover:border-[#9FD6B8]"
          >
            <RefreshCw size={14} aria-hidden /> Refresh
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            ["Awaiting acceptance", counts.PENDING_ACCEPTANCE ?? 0, "bg-[#FFF6E5] text-[#A4680A]"],
            ["To pack", (counts.ACCEPTED ?? 0) + (counts.PROCESSING ?? 0), "bg-[#EAF4FF] text-[#1C64A8]"],
            ["Shipped", counts.SHIPPED ?? 0, "bg-[#EEEBFF] text-[#5B45B8]"],
            ["Delivered", counts.DELIVERED ?? 0, "bg-[#E8F8EE] text-[#1F7A46]"],
          ].map(([label, value, tone]) => (
            <span key={String(label)} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[10.5px] font-bold ${tone}`}>
              {label}
              <span className="rounded-full bg-white/70 px-1.5 py-0.5 text-[10px] font-extrabold">{String(value)}</span>
            </span>
          ))}
        </div>
      </header>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Filter orders" className="flex gap-2 overflow-x-auto soft-scrollbar">
          {filters.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                setFilter(option.value);
                setPage(1);
              }}
              aria-pressed={filter === option.value}
              className={`shrink-0 rounded-full px-3.5 py-2 text-[11.5px] font-bold transition ${
                filter === option.value
                  ? "bg-[#2F8A5B] text-white shadow-[0_4px_14px_rgba(47,138,91,.22)]"
                  : "border border-[#E4EAF0] bg-white text-[#55606D] hover:border-[#B9DEC9]"
              }`}
            >
              {option.label}
              {counts[option.value] ? <span className="ml-1.5 text-[10px] font-extrabold opacity-70">{counts[option.value]}</span> : null}
            </button>
          ))}
        </nav>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            void load(filter, search, 1);
          }}
          className="flex h-11 items-center gap-2 rounded-xl border border-[#E4EAF0] bg-white px-3 lg:w-72"
        >
          <Search size={15} className="text-[#9AA3AF]" aria-hidden />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search orders"
            placeholder="Order ID, product or SKU"
            className="w-full bg-transparent text-[12.5px] outline-none"
          />
        </form>
      </div>

      {error ? <p role="alert" className="rounded-xl border border-[#FFD9D9] bg-[#FFF5F5] p-3 text-[11.5px] text-[#B0243F]">{error}</p> : null}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((key) => <div key={key} className="h-32 animate-pulse rounded-[4px] bg-[#F3F6F8]" />)}
        </div>
      ) : !orders.length ? (
        <div className="rounded-[4px] border border-dashed border-[#D5DEE6] bg-white px-6 py-14 text-center">
          <Package size={24} className="mx-auto text-[#B9C4CE]" aria-hidden />
          <p className="mt-3 text-[13px] font-bold text-[#22303F]">No orders in this view</p>
          <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-5 text-[#5C6875]">
            New customer orders appear here as soon as the shopper pays, including cash-on-delivery orders.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const address = order.order.addressSnapshot;
            const phone = address?.phone ?? order.order.customerPhone ?? "";
            const pending = order.status === "PENDING_ACCEPTANCE";
            const canManage = ["ACCEPTED", "PROCESSING"].includes(order.status);
            return (
              <article key={order.id} className="overflow-hidden rounded-[4px] border border-[#E7EDF3] bg-white shadow-[0_1px_2px_rgba(34,48,63,.04)]">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F0F4F8] bg-[linear-gradient(120deg,#FAFFFC_0%,#F7FBFF_100%)] px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-[.1em] text-[#8E99A5]">Order</span>
                      <span className="font-mono text-[12px] font-extrabold text-[#22303F]">#{order.id.slice(-8).toUpperCase()}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.05em] ${statusTone[order.status] ?? "bg-[#F2F3F6] text-[#6B7183]"}`}>
                        {statusLabel[order.status] ?? order.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] text-[#8E99A5]">
                      {new Date(order.createdAt).toLocaleString("en-BD")} · parent order {order.order.id.slice(-8).toUpperCase()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[15px] font-extrabold text-[#22303F]">{money(order.subtotalPaisa)}</p>
                    <Link href={`/seller/orders/${encodeURIComponent(order.id)}/invoice`} className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-bold text-[#2F8A5B] underline">
                      <FileText size={12} aria-hidden /> Invoice
                    </Link>
                  </div>
                </div>

                <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#8E99A5]">Items</p>
                    <ul className="mt-1.5 space-y-1">
                      {order.items.map((item) => (
                        <li key={item.id} className="text-[11.5px] text-[#42505F]">
                          <span className="font-semibold">{item.productNameEn}</span> × {item.quantity}
                          <span className="text-[#8E99A5]">
                            {[item.variantColorName, item.variantSize ? `Size ${item.variantSize}` : null, item.variantSku].filter(Boolean).length
                              ? ` · ${[item.variantColorName, item.variantSize ? `Size ${item.variantSize}` : null, item.variantSku].filter(Boolean).join(" / ")}`
                              : ""}
                          </span>
                          <span className="ml-1 font-semibold text-[#22303F]">{money(item.lineTotalPaisa)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#8E99A5]">Deliver to</p>
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-[#22303F]">
                      <MapPin size={12} className="text-[#2F8A5B]" aria-hidden /> {address?.recipientName || "Customer"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#5C6875]">
                      {[address?.addressLine, address?.upazila, address?.district].filter(Boolean).join(", ")}
                    </p>
                    {phone ? (
                      <a href={`tel:${phone}`} className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#1C64A8]">
                        <Phone size={11} aria-hidden /> {phone}
                      </a>
                    ) : null}
                  </div>
                </div>

                {order.rejectionReason ? (
                  <p className="border-t border-[#F0F4F8] px-5 py-2.5 text-[11px] font-semibold text-[#B0243F]">
                    Reason: {order.rejectionReason}
                  </p>
                ) : null}

                {order.shipment?.trackingNumber ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0F4F8] px-5 py-3.5 text-[11.5px] text-[#42505F]">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck size={14} className="text-[#5B45B8]" aria-hidden />
                      <span><strong className="text-[#22303F]">{order.shipment.courierName ?? "Courier"}</strong> · {order.shipment.trackingNumber}{order.shipment.providerStatus ? ` · ${order.shipment.providerStatus}` : ""}</span>
                      {order.shipment.trackingUrl ? <a href={order.shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-bold text-[#1C64A8] underline">Track</a> : null}
                    </span>
                    <button
                      type="button"
                      disabled={busy === `refresh:${order.id}`}
                      onClick={() => void refreshDelivery(order)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE5EC] px-2.5 text-[10px] font-bold uppercase tracking-[.04em] text-[#55606D] disabled:opacity-50"
                    >
                      {busy === `refresh:${order.id}` ? <LoaderCircle size={11} className="animate-spin" aria-hidden /> : <RefreshCw size={11} aria-hidden />} Refresh
                    </button>
                  </div>
                ) : null}

                {canManage && !order.shipment ? (
                  <div className="space-y-3 border-t border-[#F0F4F8] bg-[#FBFDFF] px-5 py-4">
                    <div className="flex flex-wrap items-end gap-2">
                      <p className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[#42505F]">
                        <Package size={13} className="text-[#2F8A5B]" aria-hidden /> {order.parcelReadyAt ? "Parcel is ready — you can update its size" : "Pack the parcel, then mark it ready"}
                      </p>
                      {([
                        ["weightGrams", "Weight (g)"],
                        ["lengthCm", "Length (cm)"],
                        ["widthCm", "Width (cm)"],
                        ["heightCm", "Height (cm)"],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="text-[9px] font-bold uppercase tracking-[.06em] text-[#8E99A5]">
                          {label}
                          <input
                            type="number"
                            min={1}
                            value={parcels[order.id]?.[key] ?? ""}
                            onChange={(event) => setParcels((current) => ({ ...current, [order.id]: { ...(current[order.id] ?? {}), [key]: event.target.value } }))}
                            className="mt-0.5 block h-8 w-20 rounded-lg border border-[#D5DEE6] px-2 text-[11px] text-[#22303F]"
                          />
                        </label>
                      ))}
                      <button
                        type="button"
                        disabled={busy === `ready:${order.id}`}
                        onClick={() => void ready(order)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2F8A5B] px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[#2F8A5B] disabled:opacity-50"
                      >
                        {busy === `ready:${order.id}` ? <LoaderCircle size={12} className="animate-spin" aria-hidden /> : <Package size={12} aria-hidden />} {order.parcelReadyAt ? "Update parcel" : "Mark ready"}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="inline-flex items-center gap-1.5 text-[10.5px] text-[#42505F]">
                        <Truck size={13} className="text-[#1C64A8]" aria-hidden /> Book a courier
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <select
                          aria-label="Delivery partner"
                          className="h-9 rounded-lg border border-[#D5DEE6] px-2 text-[11px] font-semibold text-[#22303F]"
                          value={choices[order.id] ?? couriers.find((courier) => courier.enabled && courier.ready)?.provider ?? ""}
                          onChange={(event) => setChoices((current) => ({ ...current, [order.id]: event.target.value }))}
                        >
                          {couriers.length === 0 ? <option value="">No courier connected</option> : null}
                          {couriers.map((courier) => (
                            <option key={courier.provider} value={courier.provider} disabled={!courier.ready}>
                              {courier.label}{courier.ready ? "" : courier.enabled ? " (keys missing)" : " (off)"}
                            </option>
                          ))}
                        </select>
                        {pickupOptions.length > 0 ? (
                          <select
                            aria-label="Pickup address for this parcel"
                            className="h-9 max-w-[210px] rounded-lg border border-[#D5DEE6] px-2 text-[11px] font-semibold text-[#22303F]"
                            value={pickupChoices[order.id] ?? (pickupOptions.find((pickup) => pickup.isDefault)?.id ?? "")}
                            onChange={(event) => setPickupChoices((current) => ({ ...current, [order.id]: event.target.value }))}
                          >
                            {pickupOptions.map((pickup) => (
                              <option key={pickup.id} value={pickup.id} disabled={pickup.isActive === false || ["REJECTED", "FLAGGED", "SUSPENDED"].includes(pickup.verificationStatus ?? "")}>
                                {pickup.label || pickup.addressLine}{pickup.isDefault ? " (default)" : ""}
                                {pickup.verificationStatus && pickup.verificationStatus !== "VERIFIED" && pickup.verificationStatus !== "UNVERIFIED" ? ` · ${pickup.verificationStatus.toLowerCase()}` : ""}
                              </option>
                            ))}
                          </select>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy === `book:${order.id}` || !order.parcelReadyAt}
                          title={order.parcelReadyAt ? undefined : "Mark the parcel ready first"}
                          onClick={() => void book(order)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1C64A8] px-3.5 text-[10.5px] font-bold uppercase tracking-[.04em] text-white disabled:opacity-40"
                        >
                          {busy === `book:${order.id}` ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Truck size={13} aria-hidden />} Book
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}

                {pending || canManage ? (
                  <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#F0F4F8] px-5 py-4">
                    <div className="min-w-0 flex-1">
                      {pending ? (
                        <p className="inline-flex items-center gap-1.5 text-[10.5px] text-[#42505F]">
                          <Clock3 size={13} className="text-[#A4680A]" aria-hidden /> Accept within 24 hours
                          {order.acceptanceDeadlineAt ? ` · by ${new Date(order.acceptanceDeadlineAt).toLocaleString("en-BD")}` : ""}
                        </p>
                      ) : (
                        <p className="inline-flex items-center gap-1.5 text-[10.5px] text-[#42505F]">
                          <Package size={13} className="text-[#2F8A5B]" aria-hidden /> Cancel only before the parcel ships
                        </p>
                      )}
                      <input
                        aria-label="Reason"
                        placeholder={pending ? "Reason (needed to reject or cancel)" : "Reason (needed to cancel)"}
                        value={reasons[order.id] ?? ""}
                        onChange={(event) => setReasons((current) => ({ ...current, [order.id]: event.target.value }))}
                        className="mt-1.5 h-9 w-full max-w-md rounded-lg border border-[#D5DEE6] px-2.5 text-[11px] text-[#22303F]"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy === `cancel:${order.id}`}
                        onClick={() => void act(order, "cancel")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F0C9D0] px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[#B0243F] disabled:opacity-50"
                      >
                        <Ban size={13} aria-hidden /> Cancel order
                      </button>
                      {pending ? (
                        <>
                          <button
                            type="button"
                            disabled={busy === `reject:${order.id}`}
                            onClick={() => void act(order, "reject")}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D5DEE6] px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[#55606D] disabled:opacity-50"
                          >
                            <X size={13} aria-hidden /> Reject
                          </button>
                          <button
                            type="button"
                            disabled={busy === `accept:${order.id}`}
                            onClick={() => void act(order, "accept")}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2F8A5B] px-4 text-[10.5px] font-bold uppercase tracking-[.04em] text-white transition hover:bg-[#277A50] disabled:opacity-50"
                          >
                            {busy === `accept:${order.id}` ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />} Accept order
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between gap-3 rounded-[4px] border border-[#E7EDF3] bg-white px-4 py-3">
          <button
            type="button"
            disabled={pagination.page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="inline-flex h-9 items-center rounded-lg border border-[#D5DEE6] px-3 text-[11px] font-bold text-[#55606D] disabled:opacity-40"
          >
            Previous
          </button>
          <p className="text-[11px] font-semibold text-[#8E99A5]">Page {pagination.page} of {pagination.totalPages} · {pagination.total} orders</p>
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setPage((current) => current + 1)}
            className="inline-flex h-9 items-center rounded-lg border border-[#D5DEE6] px-3 text-[11px] font-bold text-[#55606D] disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
