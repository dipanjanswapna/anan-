"use client";

import { useState } from "react";
import { LoaderCircle, Smartphone } from "lucide-react";

/**
 * Retry panel for an unpaid bKash merchant order. The buyer re-opens the
 * official bKash hosted page from here; the server creates (or replays) the
 * payment and settles it only after bKash confirms execution. No amount or
 * transaction ID is ever taken from the browser.
 */
export function BkashMerchantPanel({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/payments/bkash/initiate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const payload = (await response.json().catch(() => ({}))) as { gatewayUrl?: string; message?: string };
      if (response.status === 401) {
        window.location.assign(`/login?next=/orders/${encodeURIComponent(orderId)}`);
        return;
      }
      if (!response.ok || typeof payload.gatewayUrl !== "string") {
        throw new Error(payload.message || "bKash could not be opened. Please try again.");
      }
      window.location.assign(payload.gatewayUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "bKash could not be opened. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section className="mb-6 rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
        <Smartphone size={16} className="text-brand-600" aria-hidden /> Pay with bKash
      </h2>
      <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766]">
        This order is waiting for bKash payment. Open the official bKash page to finish it; the order is marked paid
        only after bKash confirms the payment to our server.
      </p>
      <button
        type="button"
        onClick={() => void pay()}
        disabled={busy}
        className="mt-3 inline-flex h-11 items-center gap-2 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold text-white transition hover:bg-brand-700 disabled:opacity-60"
      >
        {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Smartphone size={14} aria-hidden />}
        {busy ? "Opening bKash…" : "Pay with bKash"}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-[11px] font-semibold text-rose-700">
          {error}
        </p>
      ) : null}
    </section>
  );
}
