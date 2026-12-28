"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatTaka } from "@/lib/format";

type Field = { key: string; label: string; type: "text" | "textarea" | "number" | "email" | "select"; required: boolean; options?: string[]; placeholder?: string; help?: string };
type Plan = { id: string; name: string; pricePaisa: number; durationDays: number | null; stockLabel: string | null; isActive: boolean };
type Quote = {
  subtotalPaisa: string;
  discountPaisa: string;
  totalPaisa: string;
  promoCode: string | null;
  discounts: { label: string; code: string | null; amountPaisa: string }[];
};

export function DigitalBuyForm({
  productName,
  deliveryMode,
  plans,
  inputSchema,
}: {
  productName: string;
  deliveryMode: "CODE_POOL" | "MANUAL" | "PROVIDER_API" | "INSTANT_DOWNLOAD";
  plans: Plan[];
  inputSchema: Field[];
}) {
  const router = useRouter();
  const activePlans = plans.filter((plan) => plan.isActive);
  const [planId, setPlanId] = useState(activePlans[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [promoInput, setPromoInput] = useState("");
  const [promoQuote, setPromoQuote] = useState<Quote | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState("");
  const plan = activePlans.find((row) => row.id === planId) ?? activePlans[0];
  const maxQuantity = deliveryMode === "CODE_POOL" ? 1 : 10;
  const grossTotal = (plan?.pricePaisa ?? 0) * quantity;
  const total = promoQuote ? Number(promoQuote.totalPaisa) : grossTotal;

  const missing = useMemo(
    () => inputSchema.filter((field) => field.required && !values[field.key]?.trim()),
    [inputSchema, values],
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!plan) return;
    if (missing.length) {
      setError(`Please fill: ${missing.map((field) => field.label).join(", ")}`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/digital/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: [{ planId: plan.id, quantity, input: values }],
          idempotencyKey: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          paymentMethod: "MANUAL",
          ...(promoQuote?.promoCode ? { promoCode: promoQuote.promoCode } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      if (!response.ok) throw new Error(payload.message || "Could not place the digital order.");
      router.push(`/digital/orders/${payload.order.id}?placed=1`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not place the digital order.");
    } finally {
      setBusy(false);
    }
  }

  async function applyCode() {
    if (!plan) return;
    setPromoBusy(true);
    setPromoError("");
    try {
      const response = await fetch("/api/promotions/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          channel: "DIGITAL",
          items: [{ planId: plan.id, quantity }],
          ...(promoInput.trim() ? { promoCode: promoInput.trim() } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      if (!response.ok) throw new Error(payload.message || "This promo code could not be applied.");
      setPromoQuote(payload.quote as Quote);
      setPromoInput((payload.quote as Quote).promoCode ?? promoInput.trim().toUpperCase());
    } catch (reason) {
      setPromoError(reason instanceof Error ? reason.message : "This promo code could not be applied.");
    } finally {
      setPromoBusy(false);
    }
  }

  if (!plan) {
    return <div className="rounded-[6px] border border-[#EAEAEC] bg-white p-5 text-sm text-[#535766]">This product has no active plan right now.</div>;
  }

  return (
    <form onSubmit={submit} className="rounded-[6px] border border-[#EAEAEC] bg-white p-5 shadow-[0_12px_32px_rgba(40,44,63,.06)]">
      <p className="text-[10.5px] font-extrabold uppercase tracking-[.12em] text-[#5F636E]">Choose a plan</p>
      <div className="mt-2 space-y-2">
        {activePlans.map((row) => (
          <label
            key={row.id}
            className={`flex cursor-pointer items-center justify-between gap-3 rounded-[4px] border px-3 py-2.5 ${planId === row.id ? "border-[#FF3F6C] bg-[#FFF7F9]" : "border-[#EAEAEC] hover:border-[#D4D5D9]"}`}
          >
            <span className="flex items-center gap-2 text-sm font-bold text-[#282C3F]">
              <input
                type="radio"
                name="plan"
                value={row.id}
                checked={planId === row.id}
                onChange={() => {
                  setPlanId(row.id);
                  setPromoQuote(null);
                  setPromoError("");
                }}
                className="accent-[#FF3F6C]"
              />
              {row.name}
              {row.durationDays ? <span className="text-[10.5px] font-semibold text-[#5F636E]">{row.durationDays} days</span> : null}
            </span>
            <span className="text-sm font-extrabold text-[#282C3F]">{formatTaka(row.pricePaisa)}</span>
          </label>
        ))}
      </div>

      {inputSchema.length > 0 && (
        <div className="mt-5 space-y-3">
          <p className="text-[10.5px] font-extrabold uppercase tracking-[.12em] text-[#5F636E]">Details for delivery</p>
          {inputSchema.map((field) => (
            <label key={field.key} className="block">
              <span className="field-label">{field.label}{field.required ? " *" : ""}</span>
              {field.type === "select" ? (
                <select
                  value={values[field.key] ?? ""}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                  className="field-input"
                  required={field.required}
                >
                  <option value="">Select {field.label}</option>
                  {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : field.type === "textarea" ? (
                <textarea
                  value={values[field.key] ?? ""}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                  className="field-input min-h-[76px]"
                  placeholder={field.placeholder}
                  required={field.required}
                  maxLength={500}
                />
              ) : (
                <input
                  type={field.type === "number" ? "text" : field.type}
                  inputMode={field.type === "number" ? "numeric" : undefined}
                  value={values[field.key] ?? ""}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                  className="field-input"
                  placeholder={field.placeholder}
                  required={field.required}
                  maxLength={120}
                />
              )}
              {field.help && <span className="field-hint">{field.help}</span>}
            </label>
          ))}
        </div>
      )}

      {maxQuantity > 1 && (
        <label className="mt-4 block">
          <span className="field-label">Quantity</span>
          <select
            value={quantity}
            onChange={(event) => {
              setQuantity(Number(event.target.value));
              setPromoQuote(null);
              setPromoError("");
            }}
            className="field-input"
          >
            {Array.from({ length: maxQuantity }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      )}

      <div className="mt-4 border-t border-[#EAEAEC] pt-4">
        <label htmlFor="digital-promo" className="text-[10.5px] font-extrabold uppercase tracking-[.12em] text-[#5F636E]">Promo code</label>
        <div className="mt-1.5 flex gap-1.5">
          <input
            id="digital-promo"
            value={promoInput}
            onChange={(event) => setPromoInput(event.target.value.toUpperCase())}
            placeholder="e.g. CHATGPT15"
            maxLength={40}
            className="field-input mt-0 font-mono"
          />
          <button
            type="button"
            onClick={() => void applyCode()}
            disabled={promoBusy || !promoInput.trim()}
            className="h-11 shrink-0 rounded-[4px] border border-[#D4D5D9] px-4 text-[12px] font-extrabold text-[#282C3F] disabled:opacity-50"
          >
            {promoBusy ? "Checking…" : "Apply"}
          </button>
        </div>
        {promoError ? <p className="mt-1.5 text-[11px] font-bold text-[#d92c52]">{promoError}</p> : null}
        {promoQuote?.promoCode ? (
          <p className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-[#0b6b56]">
            <span>{promoQuote.promoCode} applied</span>
            <button
              type="button"
              onClick={() => {
                setPromoInput("");
                setPromoQuote(null);
                setPromoError("");
              }}
              className="font-bold text-[#5F636E] underline"
            >
              Remove
            </button>
          </p>
        ) : null}
      </div>

      {promoQuote && Number(promoQuote.discountPaisa) > 0 ? (
        <dl className="mt-3 space-y-1 border-t border-[#EAEAEC] pt-3 text-[11.5px]">
          <div className="flex justify-between gap-2"><dt className="text-[#5F636E]">Subtotal</dt><dd className="font-semibold text-[#535766]">{formatTaka(promoQuote.subtotalPaisa)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-[#5F636E]">Discount</dt><dd className="font-bold text-[#0b6b56]">−{formatTaka(promoQuote.discountPaisa)}</dd></div>
          {promoQuote.discounts.map((row) => (
            <div key={`${row.label}-${row.code ?? ""}`} className="flex justify-between gap-2 pl-2 text-[10.5px]">
              <dt className="text-[#5F636E]">{row.code ? `${row.code} · ${row.label}` : row.label}</dt>
              <dd className="text-[#535766]">−{formatTaka(row.amountPaisa)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="mt-4 flex items-center justify-between border-t border-[#EAEAEC] pt-4">
        <div>
          <p className="text-[10.5px] font-extrabold uppercase tracking-[.12em] text-[#5F636E]">Total</p>
          <p className="text-xl font-extrabold text-[#282C3F]">{formatTaka(total)}</p>
        </div>
        <button type="submit" disabled={busy} className="inline-flex h-11 items-center justify-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-6 text-sm font-extrabold text-white transition hover:bg-[#e63560] disabled:opacity-60">
          {busy ? "Placing order…" : "Place digital order"}
        </button>
      </div>

      <p className="mt-3 text-[11px] leading-5 text-[#5F636E]">
        After placing the order, complete payment manually using the instructions ANAN gives you for your order number. Staff verify the reference before any code or download is released; card details are never collected here.
      </p>
      {error && <p className="mt-2 rounded-[3px] bg-[#FFF0F4] px-3 py-2 text-xs font-bold text-[#d92c52]">{error}</p>}
      <p className="mt-2 text-[10.5px] text-[#5F636E]">Ordering: {productName}. Delivery route: {deliveryMode.replaceAll("_", " ").toLowerCase()}.</p>
    </form>
  );
}
