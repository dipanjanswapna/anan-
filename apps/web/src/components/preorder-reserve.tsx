"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, LoaderCircle, Minus, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatTaka } from "@/lib/format";

export type PreOrderInfo = {
  status: string;
  acceptingReservations?: boolean;
  blocksRegularSale?: boolean;
  startAt: string;
  endAt: string | null;
  expectedStockArrival: string | null;
  expectedDeliveryFrom: string | null;
  expectedDeliveryTo: string | null;
  minQuantity: number | null;
  maxQuantity: number | null;
  targetQuantity: number | null;
  advanceType: "NONE" | "PERCENT" | "FIXED";
  advancePercent: number | null;
  advancePaisa: string | null;
  balanceDueTiming: string;
  description: string | null;
  terms: string | null;
  allocationPolicy: string | null;
  cancellationPolicy: string | null;
  priceSnapshotPaisa: string;
  reservedQuantity: number;
  reservationCount: number;
};

const dateText = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("en-BD", { day: "numeric", month: "short", year: "numeric" }) : null;

const timingText = (value: string) =>
  value === "ON_STOCK_ARRIVAL" ? "when the stock arrives" : value === "BEFORE_SHIPMENT" ? "before the parcel ships" : "on delivery (cash on delivery rules apply)";

/** Advance for one line, straight from the campaign's own numbers. */
function advanceFor(info: PreOrderInfo, unitPricePaisa: bigint, quantity: number) {
  if (info.advanceType === "NONE") return 0n;
  const line = unitPricePaisa * BigInt(quantity);
  if (info.advanceType === "PERCENT") return (line * BigInt(info.advancePercent ?? 0) + 50n) / 100n;
  return BigInt(info.advancePaisa ?? "0") * BigInt(quantity);
}

/**
 * Pre-order panel on the product page. It shows the campaign's real numbers:
 * the advance the seller chose, what is left to pay and when the money is due.
 * Nothing is invented when the seller has not published a term.
 */
export function PreOrderReserve({ productId, pricePaisa, info }: { productId: string; pricePaisa: string; info: PreOrderInfo }) {
  const router = useRouter();
  const min = info.minQuantity ?? 1;
  const max = info.maxQuantity ?? Math.max(1, (info.targetQuantity ?? 99) - info.reservedQuantity);
  const [quantity, setQuantity] = useState(min);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ id: string; reservationCode: string; advanceDuePaisa: string; codDuePaisa: string } | null>(null);
  const [addresses, setAddresses] = useState<Array<{ id: string; label: string; recipientName: string; phone: string; addressLine: string; district: string; isDefault: boolean }>>([]);
  const [addressId, setAddressId] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/account/me/addresses", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        const rows = (payload.addresses ?? []) as typeof addresses;
        if (cancelled) return;
        setAddresses(rows);
        setAddressId(rows.find((row) => row.isDefault)?.id ?? rows[0]?.id ?? "");
      } catch { /* address list is optional until reserving */ }
    })();
    return () => { cancelled = true; };
  }, []);

  async function payAdvance() {
    if (!done) return;
    setPaying(true);
    setPayError("");
    try {
      const response = await fetch(`/api/payments/sslcommerz/preorder/${encodeURIComponent(done.id)}/initiate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Online payment could not start.");
      window.location.assign(payload.gatewayUrl);
    } catch (reason) {
      setPayError(reason instanceof Error ? reason.message : "Online payment could not start.");
    } finally {
      setPaying(false);
    }
  }

  const unitPrice = BigInt(pricePaisa || info.priceSnapshotPaisa);
  const advance = useMemo(() => advanceFor(info, unitPrice, quantity), [info, unitPrice, quantity]);
  const total = unitPrice * BigInt(quantity);
  const remaining = total - advance;
  const open = info.status === "ACTIVE";

  async function reserve() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/me/preorders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId, quantity, ...(addressId ? { addressId } : {}), ...(note.trim() ? { note: note.trim() } : {}) }),
      });
      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The pre-order was not saved.");
      setDone({
        id: payload.reservation?.id ?? "",
        reservationCode: payload.reservation?.reservationCode ?? "saved",
        advanceDuePaisa: payload.reservation?.advanceDuePaisa ?? "0",
        codDuePaisa: payload.reservation?.outstandingPaisa ?? "0",
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The pre-order was not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="preorder" className="mt-3 rounded-[4px] border border-[#282C3F] bg-[#FCFBFE] p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F]">
        <CalendarClock size={14} className="text-[#C21847]" aria-hidden /> Pre-order
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[9.5px] font-bold ${open ? "bg-[#03A685] text-white" : "bg-[#EAEAEC] text-[#535766]"}`}>
          {open ? "Open" : info.status.replaceAll("_", " ")}
        </span>
      </p>

      <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766]">
        {info.description || "Reserve this product before the stock arrives. Your reservation is kept for you."}
      </p>

      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#535766]">
        {dateText(info.expectedStockArrival) ? (<><dt className="text-[#5F636E]">Stock expected</dt><dd className="font-semibold text-[#282C3F]">{dateText(info.expectedStockArrival)}</dd></>) : null}
        {dateText(info.expectedDeliveryFrom) ? (<><dt className="text-[#5F636E]">Delivery</dt><dd className="font-semibold text-[#282C3F]">{dateText(info.expectedDeliveryFrom)}{info.expectedDeliveryTo ? ` – ${dateText(info.expectedDeliveryTo)}` : ""}</dd></>) : null}
        {info.endAt ? (<><dt className="text-[#5F636E]">Pre-order closes</dt><dd className="font-semibold text-[#282C3F]">{dateText(info.endAt)}</dd></>) : null}
        <dt className="text-[#5F636E]">Reserved so far</dt><dd className="font-semibold text-[#282C3F]">{info.reservedQuantity} units · {info.reservationCount} customer{info.reservationCount === 1 ? "" : "s"}{info.targetQuantity ? ` of ${info.targetQuantity}` : ""}</dd>
      </dl>

      {done ? (
        <div className="mt-3 rounded-[4px] border border-[#03A685] bg-white p-3">
          <p className="text-[12px] font-bold text-[#03A685]">Pre-order saved · {done.reservationCode}</p>
          <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">
            {BigInt(done.advanceDuePaisa) > 0n
              ? `Pay ${formatTaka(done.advanceDuePaisa)} advance now with card, bKash or bank. The rest (${formatTaka(done.codDuePaisa)}) is cash on delivery.`
              : `No advance is needed. The seller calls you to confirm, then the full ${formatTaka(done.codDuePaisa)} is cash on delivery.`}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {BigInt(done.advanceDuePaisa) > 0n && done.id ? (
              <button type="button" onClick={() => void payAdvance()} disabled={paying} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-3 text-[11.5px] font-bold text-white disabled:opacity-60">
                {paying ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null}
                {paying ? "Opening gateway…" : "Pay advance online"}
              </button>
            ) : null}
            <Link href="/account/preorders" className="text-[11px] font-bold text-[#C21847] underline">View my pre-orders</Link>
          </div>
          {payError ? <p role="alert" className="mt-1 text-[11px] text-rose-700">{payError}</p> : null}
        </div>
      ) : open ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="flex h-10 items-center gap-1 rounded border border-[#D4D5D9] bg-white px-1">
              <button type="button" onClick={() => setQuantity((value) => Math.max(min, value - 1))} disabled={quantity <= min} aria-label="Decrease pre-order quantity" className="grid h-8 w-8 place-items-center text-[#535766] disabled:opacity-30"><Minus size={13} aria-hidden /></button>
              <span aria-live="polite" className="min-w-6 text-center text-[13px] font-bold text-[#282C3F]">{quantity}</span>
              <button type="button" onClick={() => setQuantity((value) => Math.min(Math.max(min, max), value + 1))} disabled={quantity >= max} aria-label="Increase pre-order quantity" className="grid h-8 w-8 place-items-center text-[#535766] disabled:opacity-30"><Plus size={13} aria-hidden /></button>
            </div>
            <p className="text-[11.5px] text-[#535766]">Total <b className="text-[#282C3F]">{formatTaka(total.toString())}</b></p>
          </div>

          <div className="mt-2 rounded-[4px] bg-white p-2.5 text-[11.5px]">
            <p className="flex justify-between gap-2"><span className="text-[#535766]">Pay now (advance)</span><b className="text-[#282C3F]">{formatTaka(advance.toString())}</b></p>
            <p className="mt-0.5 flex justify-between gap-2"><span className="text-[#535766]">Pay later</span><b className="text-[#282C3F]">{formatTaka(remaining.toString())}</b></p>
            <p className="mt-1 text-[10.5px] text-[#5F636E]">
              {info.advanceType === "NONE"
                ? "The seller asks for no advance. You pay the full amount later."
                : `Balance is due ${timingText(info.balanceDueTiming)}.`}
            </p>
          </div>

          <label className="mt-2 block text-[11px] font-semibold text-[#535766]">
            Delivery address
            <select value={addressId} onChange={(event) => setAddressId(event.target.value)} className="mt-1 h-9 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-[12px] text-[#282C3F] outline-none focus:border-[#FF3F6C]">
              {addresses.length === 0 ? <option value="">No saved address — add one in your account</option> : null}
              {addresses.map((row) => (
                <option key={row.id} value={row.id}>{row.label} · {row.recipientName} · {row.addressLine}, {row.district}</option>
              ))}
            </select>
            {addresses.length === 0 ? <span className="mt-1 block text-[10.5px] text-[#5F636E]">The reservation becomes a delivery order, so it needs an address. <Link href="/account?section=addresses" className="font-bold text-[#C21847] underline">Add an address</Link></span> : null}
          </label>

          <label className="mt-2 block text-[11px] font-semibold text-[#535766]">
            Note for the seller (optional)
            <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} className="mt-1 h-9 w-full rounded-[4px] border border-[#D4D5D9] px-2 text-[12px] outline-none focus:border-[#FF3F6C]" />
          </label>

          <button type="button" onClick={() => void reserve()} disabled={busy || addresses.length === 0} className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[4px] bg-[#282C3F] text-[12px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-60">
            {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <CalendarClock size={15} aria-hidden />}
            {busy ? "Reserving…" : `Pre-order now${advance > 0n ? ` · ${formatTaka(advance.toString())} advance` : ""}`}
          </button>
        </>
      ) : (
        <p className="mt-2 rounded-[4px] bg-white p-2.5 text-[11.5px] text-[#535766]">
          This pre-order is closed. Existing reservations are still being fulfilled.
        </p>
      )}

      {error ? <p role="alert" className="mt-2 text-[11.5px] font-semibold text-rose-700">{error}</p> : null}

      {info.terms || info.allocationPolicy || info.cancellationPolicy ? (
        <details className="mt-2 text-[11px] text-[#535766]">
          <summary className="cursor-pointer font-bold text-[#282C3F]">Terms &amp; conditions</summary>
          {info.terms ? <p className="mt-1 whitespace-pre-line leading-5">{info.terms}</p> : null}
          {info.allocationPolicy ? <p className="mt-1 leading-5"><b>Allocation:</b> {info.allocationPolicy}</p> : null}
          {info.cancellationPolicy ? <p className="mt-1 leading-5"><b>Cancellation:</b> {info.cancellationPolicy}</p> : null}
        </details>
      ) : null}
    </section>
  );
}
