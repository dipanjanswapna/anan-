"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, XCircle } from "lucide-react";
import { formatTaka } from "@/lib/format";

type Outcome = "success" | "fail" | "cancel";

type PaymentState = {
  order: { id: string; status: string; paymentMethod: string; paymentStatus: string; totalPaisa: string };
  payment: { attemptId: string; status: string; amountPaisa: string; currency: string; paidAt: string | null; failureReason: string | null } | null;
};

const copy: Record<Outcome, { title: string; body: string; icon: typeof CheckCircle2 }> = {
  success: {
    title: "Payment received",
    body: "The gateway returned you here. We confirm the payment with the provider’s order-validation API before the order is marked paid.",
    icon: CheckCircle2,
  },
  fail: {
    title: "Payment failed",
    body: "The gateway declined this payment. No money was taken by ANAN; you can try again from your order page.",
    icon: XCircle,
  },
  cancel: {
    title: "Payment cancelled",
    body: "You closed the payment page before paying. Your order is still waiting and you can pay for it from your order page.",
    icon: AlertTriangle,
  },
};

/**
 * The return page never decides payment state. It reads the API's record and
 * shows it; a page visit alone can never mark an order paid.
 */
export function PaymentResult({ outcome, orderId }: { outcome: Outcome; orderId?: string }) {
  const [state, setState] = useState<PaymentState | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);
  const meta = copy[outcome];
  const Icon = meta.icon;

  useEffect(() => {
    if (!orderId) {
      setChecking(false);
      setError("No order reference was returned by the gateway.");
      return;
    }
    let cancelled = false;
    // A success return can arrive before the IPN. Poll briefly instead of
    // claiming success on the strength of a redirect.
    const attempts = outcome === "success" ? 6 : 1;
    void (async () => {
      for (let index = 0; index < attempts; index += 1) {
        try {
          const response = await fetch(`/api/payments/sslcommerz/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" });
          const payload = await response.json().catch(() => ({}));
          if (cancelled) return;
          if (response.ok) {
            setState(payload as PaymentState);
            if ((payload as PaymentState).order.paymentStatus === "PAID") break;
          } else if (response.status !== 401) {
            setError(payload.message || "We could not read this order’s payment status.");
            break;
          } else {
            setError("Please sign in to see this order’s payment status.");
            break;
          }
        } catch {
          if (!cancelled) setError("We could not reach the payment service.");
        }
        if (index < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 2500));
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, outcome]);

  const paid = state?.order.paymentStatus === "PAID";
  const review = state?.payment?.status === "REVIEW_REQUIRED";
  const pending = Boolean(state) && !paid && !review && state?.payment?.status === "INITIATED";

  return (
    <section className="container-shell max-w-2xl py-12">
      <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${
              paid ? "bg-emerald-50 text-emerald-700" : review || outcome === "fail" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
            }`}
          >
            <Icon size={20} aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-[#282C3F]">
              {paid ? "Order paid" : review ? "Payment under review" : meta.title}
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-5 text-[#535766]">
              {paid
                ? "The gateway confirmed this payment and your order is recorded as paid."
                : review
                  ? "The gateway flagged this payment for review. The order will not be fulfilled until an administrator clears it."
                  : meta.body}
            </p>
          </div>
        </div>

        {checking ? (
          <p className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#faf8fd] px-3 py-2 text-[11.5px] font-semibold text-[#6f6380]">
            <Clock size={13} className="animate-pulse" aria-hidden /> Checking the payment status with ANAN…
          </p>
        ) : null}
        {pending ? (
          <p className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] font-semibold text-amber-800">
            The gateway has not confirmed this payment yet. This page updates when the confirmation arrives.
          </p>
        ) : null}
        {error ? <p role="alert" className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">{error}</p> : null}

        {state ? (
          <dl className="mt-5 grid gap-2 border-t border-[#f2eef7] pt-4 text-[12px] sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Order</dt>
              <dd className="mt-0.5 break-all font-bold text-[#282C3F]">{state.order.id}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Amount</dt>
              <dd className="mt-0.5 font-bold text-[#282C3F]">{formatTaka(state.order.totalPaisa)}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Payment</dt>
              <dd className="mt-0.5 font-bold text-[#282C3F]">{state.order.paymentStatus.replaceAll("_", " ")}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-bold uppercase tracking-[.1em] text-[#94969F]">Order status</dt>
              <dd className="mt-0.5 font-bold text-[#282C3F]">{state.order.status.replaceAll("_", " ")}</dd>
            </div>
          </dl>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-3">
          {orderId ? (
            <Link
              href={`/orders/${orderId}`}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-[12px] font-extrabold text-white hover:bg-brand-700"
            >
              View order <ArrowRight size={14} aria-hidden />
            </Link>
          ) : null}
          <Link href="/products" className="inline-flex h-11 items-center rounded-xl border border-[#e9e3f2] px-5 text-[12px] font-bold text-[#6f6380]">
            Continue shopping
          </Link>
        </div>
      </div>
    </section>
  );
}
