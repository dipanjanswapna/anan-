"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, CheckCircle2, Copy, LoaderCircle, Smartphone } from "lucide-react";
import { formatTaka } from "@/lib/format";

type PaymentState = {
  platform: string | null;
  label: string | null;
  accountNumber: string | null;
  accountName: string | null;
  instructions: string | null;
  enabled: boolean;
  payment: {
    id: string;
    status: "PENDING" | "VERIFIED" | "REJECTED";
    senderNumber: string;
    trxId: string;
    amountPaisa: string;
    note: string | null;
  } | null;
};

const field = "mt-1 h-11 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[13px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[11px] font-bold text-[#5e526d]";

/**
 * Shown on the order page while a personal-number mobile money order is unpaid.
 * The buyer sends the amount to the published number, then submits the sender
 * number and the transaction ID. The API verifies it from the forwarder SMS or
 * an Admin approves it.
 */
export function MfsPaymentPanel({ orderId, totalPaisa }: { orderId: string; totalPaisa: string }) {
  const [state, setState] = useState<PaymentState | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [senderNumber, setSenderNumber] = useState("");
  const [trxId, setTrxId] = useState("");

  async function load() {
    const response = await fetch(`/api/payments/mfs/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) setState(payload as PaymentState);
    setLoading(false);
  }

  useEffect(() => {
    void load().catch(() => setLoading(false));
    // The forwarder may confirm the payment a moment after submission.
    const timer = setInterval(() => void load().catch(() => undefined), 15000);
    return () => clearInterval(timer);
  }, [orderId]);

  async function copyNumber() {
    if (!state?.accountNumber) return;
    try {
      await navigator.clipboard.writeText(state.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state?.platform) return;
    setSending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/payments/mfs/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId, platform: state.platform, senderNumber, trxId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign(`/login?next=/orders/${encodeURIComponent(orderId)}`);
        return;
      }
      if (!response.ok) throw new Error(payload.message || "The payment could not be submitted.");
      setNotice(typeof payload.message === "string" ? payload.message : "Payment submitted.");
      await load();
      if (payload.matched) window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The payment could not be submitted.");
    } finally {
      setSending(false);
    }
  }

  if (loading) return null;
  if (!state?.platform) return null;

  if (state.payment?.status === "VERIFIED") {
    return (
      <section className="mb-6 rounded-[4px] border border-emerald-200 bg-emerald-50 p-4 sm:p-5">
        <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
          <CheckCircle2 size={18} /> Payment verified
        </p>
        <p className="mt-1.5 text-xs leading-5 text-emerald-800">
          {state.label} payment {state.payment.trxId} matched this order. The seller can now process it.
        </p>
      </section>
    );
  }

  return (
    <section className="mb-6 rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
        <Smartphone size={16} className="text-brand-600" /> Pay with {state.label}
      </h2>
      {!state.enabled ? (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] font-semibold text-amber-800">
          This payment method is switched off. Contact support to finish this order.
        </p>
      ) : (
        <>
          <p className="mt-2 text-[11.5px] leading-5 text-[#535766]">
            Send <strong className="text-[#282C3F]">{formatTaka(totalPaisa)}</strong> to the number below, then
            write the number you sent from and the transaction ID from your SMS.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-[#faf7ff] p-3">
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[.1em] text-[#94969F]">{state.label} number</p>
              <p className="mt-0.5 font-mono text-base font-extrabold tracking-wide text-[#282C3F]">
                {state.accountNumber || "Not published"}
              </p>
              {state.accountName ? <p className="text-[10.5px] text-[#535766]">{state.accountName}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => void copyNumber()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 text-[11px] font-bold text-brand-700"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy number"}
            </button>
          </div>
          {state.instructions ? (
            <p className="mt-2 text-[10.5px] leading-4 text-[#8b7f9b]">{state.instructions}</p>
          ) : null}

          {state.payment ? (
            <div className="mt-3 rounded-xl border border-dashed border-[#D4D5D9] px-3 py-2.5">
              <p className="text-[11px] font-bold text-[#282C3F]">
                Submitted · {state.payment.status.toLowerCase()}
              </p>
              <p className="mt-0.5 text-[10.5px] text-[#535766]">
                {state.payment.senderNumber} · {state.payment.trxId}
              </p>
              {state.payment.note ? (
                <p className="mt-1 text-[10.5px] font-semibold text-amber-700">{state.payment.note}</p>
              ) : (
                <p className="mt-1 text-[10.5px] text-[#8b7f9b]">
                  We check each forward automatically. This page refreshes every 15 seconds.
                </p>
              )}
            </div>
          ) : null}

          <form onSubmit={submit} className="mt-3 grid gap-2.5 sm:grid-cols-2">
            <label className={labelClass}>
              Number you sent from
              <input
                className={field}
                required
                inputMode="numeric"
                placeholder="01712345678"
                maxLength={14}
                value={senderNumber}
                onChange={(event) => setSenderNumber(event.target.value.replace(/[^0-9+]/g, ""))}
              />
            </label>
            <label className={labelClass}>
              Transaction ID (TrxID)
              <input
                className={field}
                required
                minLength={6}
                maxLength={40}
                placeholder="e.g. BIK7A8G9XZ"
                value={trxId}
                onChange={(event) => setTrxId(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              />
            </label>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-[12px] font-extrabold text-white disabled:opacity-60 sm:col-span-2"
            >
              {sending ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}
              {sending ? "Submitting…" : state.payment ? "Update payment details" : "Submit payment"}
            </button>
            {error ? <p role="alert" className="text-[11px] font-semibold text-rose-700 sm:col-span-2">{error}</p> : null}
            {notice ? <p role="status" className="text-[11px] font-semibold text-emerald-700 sm:col-span-2">{notice}</p> : null}
          </form>
        </>
      )}
    </section>
  );
}
