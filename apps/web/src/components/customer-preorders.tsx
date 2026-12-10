"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CalendarClock, LoaderCircle } from "lucide-react";
import { formatTaka, formatDateTime } from "@/lib/format";

const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

type Reservation = {
  id: string; reservationCode: string; quantity: number; unitPricePaisa: string; advanceDuePaisa: string;
  paidPaisa: string; outstandingPaisa: string; totalPaisa: string; status: string; paymentStatus: string;
  termsSnapshot: string; expectedDeliveryFrom: string | null; expectedDeliveryTo: string | null;
  cancelledReason: string | null; createdAt: string;
  payments: { id: string; amountPaisa: string; method: string; createdAt: string }[];
  refund?: { amountPaisa: string; status: string; reference: string | null } | null;
  order?: { id: string; status: string; paymentStatus: string; codDuePaisa: string | null } | null;
  campaign: {
    status: string; startAt: string; endAt: string; balanceDueTiming: string;
    product: { id: string; nameEn: string; slug: string; images: { storageKey: string }[] };
    seller: { storeName: string; storeSlug: string };
  };
};

export function CustomerPreOrders() {
  const [rows, setRows] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [paying, setPaying] = useState("");

  async function payAdvance(id: string) {
    setPaying(id); setError("");
    try {
      const response = await fetch(`/api/payments/sslcommerz/preorder/${encodeURIComponent(id)}/initiate`, {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Online payment could not start.");
      window.location.assign(payload.gatewayUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Online payment could not start.");
    } finally {
      setPaying("");
    }
  }

  const load = useCallback(async () => {
    const response = await fetch("/api/account/me/preorders", { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load your pre-orders.");
    setRows((payload.reservations ?? []) as Reservation[]);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load your pre-orders.")).finally(() => setLoading(false));
  }, [load]);

  async function cancel(id: string) {
    setBusy(id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/account/me/preorders/${id}/cancel`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Cancelled by you" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The reservation was not cancelled.");
      setNotice(payload.message || "Reservation cancelled.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The reservation was not cancelled.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <h1 className="flex items-center gap-2 text-[20px] font-extrabold text-[#282C3F]"><CalendarClock size={19} className="text-[#FF3F6C]" /> My pre-orders</h1>
        <p className="mt-1 text-[12px] text-[#535766]">Every reservation, the advance you paid and what is still due.</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">{notice}</p>}
      {loading && <p className="flex items-center gap-2 text-[12px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" /> Loading…</p>}
      {!loading && !rows.length && (
        <div className="rounded-xl border border-dashed border-[#D4D5D9] bg-white p-8 text-center">
          <p className="text-[13px] font-bold text-[#282C3F]">No pre-order yet</p>
          <p className="mt-1 text-[12px] text-[#535766]">Open a product that shows “Pre-order” and reserve it there.</p>
          <Link href="/products?preorder=true" className="mt-3 inline-block text-[11.5px] font-bold text-[#FF3F6C] underline">Browse open pre-orders</Link>
        </div>
      )}

      {rows.map((row) => (
        <article key={row.id} className="rounded-xl border border-[#EAEAEC] bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <Link href={`/products/${encodeURIComponent(row.campaign.product.slug)}`} className="text-[13px] font-extrabold text-[#282C3F] hover:underline">{row.campaign.product.nameEn}</Link>
              <p className="text-[11px] text-[#535766]">{row.campaign.seller.storeName} · {row.quantity} unit{row.quantity === 1 ? "" : "s"} · {row.reservationCode}</p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.status === "CANCELLED" ? "bg-rose-100 text-rose-700" : row.status === "ALLOCATED" || row.status === "FULFILLED" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
              {label(row.status)} · {label(row.paymentStatus)}
            </span>
          </div>

          <div className="mt-2 grid gap-1 text-[11.5px] text-[#535766] sm:grid-cols-2 lg:grid-cols-4">
            <p>Total <b className="text-[#282C3F]">{formatTaka(row.totalPaisa)}</b></p>
            <p>Advance due <b className="text-[#282C3F]">{formatTaka(row.advanceDuePaisa)}</b></p>
            <p>Paid <b className="text-[#282C3F]">{formatTaka(row.paidPaisa)}</b></p>
            <p>Still to pay <b className="text-[#282C3F]">{formatTaka(row.outstandingPaisa)}</b></p>
          </div>

          {row.expectedDeliveryFrom ? (
            <p className="mt-1 text-[11px] text-[#94969F]">Expected delivery {formatDateTime(row.expectedDeliveryFrom)}{row.expectedDeliveryTo ? ` – ${formatDateTime(row.expectedDeliveryTo)}` : ""} · balance due {row.campaign.balanceDueTiming === "ON_DELIVERY" ? "on delivery" : row.campaign.balanceDueTiming === "BEFORE_SHIPMENT" ? "before shipment" : "when stock arrives"}</p>
          ) : null}
          {row.payments.length ? <p className="mt-1 text-[11px] text-[#03A685]">Advance recorded: {row.payments.map((payment) => `${formatTaka(payment.amountPaisa)} on ${formatDateTime(payment.createdAt)}`).join(" · ")}</p> : null}
          {row.cancelledReason ? <p className="mt-1 text-[11px] text-rose-700">{row.cancelledReason}</p> : null}
          {row.refund ? (
            <p className="mt-1 text-[11px] text-amber-700">
              Refund {row.refund.status === "PAID" ? "paid" : row.refund.status.toLowerCase()} · {formatTaka(row.refund.amountPaisa)}
              {row.refund.reference ? ` · reference ${row.refund.reference}` : ""}
            </p>
          ) : null}

          {row.order?.codDuePaisa ? (
            <p className="mt-1 text-[11px] text-[#535766]">Cash due at delivery <b className="text-[#282C3F]">{formatTaka(row.order.codDuePaisa)}</b></p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {row.status === "RESERVED" && BigInt(row.advanceDuePaisa) > BigInt(row.paidPaisa) ? (
              <button type="button" onClick={() => void payAdvance(row.id)} disabled={paying === row.id} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#FF5C86] px-3 text-[11px] font-bold text-white disabled:opacity-60">
                {paying === row.id ? "Opening gateway…" : `Pay ${formatTaka((BigInt(row.advanceDuePaisa) - BigInt(row.paidPaisa)).toString())} advance`}
              </button>
            ) : null}
            <details className="text-[11px] text-[#535766]">
              <summary className="cursor-pointer font-bold text-[#282C3F]">Terms you agreed to</summary>
              <p className="mt-1 whitespace-pre-line leading-5">{row.termsSnapshot}</p>
            </details>
            {row.status === "RESERVED" ? (
              <button type="button" onClick={() => void cancel(row.id)} disabled={busy === row.id} className="ml-auto h-8 rounded-lg border border-rose-200 px-3 text-[11px] font-bold text-rose-700 disabled:opacity-50">
                {busy === row.id ? "Cancelling…" : "Cancel reservation"}
              </button>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}
