"use client";

import type { FormEvent, ReactNode } from "react";
import { CalendarClock, Sparkles, TicketPercent, X } from "lucide-react";
import { formatTaka } from "@/lib/format";

export const couponFieldLabel = "block text-[11px] font-extrabold uppercase tracking-[.07em] text-[#535766]";
export const couponFieldInput =
  "mt-1.5 h-10 w-full rounded-[6px] border border-[#D4D5D9] bg-white px-3 text-[13px] font-medium text-[#282C3F] outline-none transition placeholder:text-[#B6B8C2] focus:border-[#FF3F6C] focus:ring-4 focus:ring-[#FF3F6C]/10";
export const couponFieldStackInput =
  "mt-1.5 w-full rounded-[6px] border border-[#D4D5D9] bg-white px-3 py-2.5 text-[13px] font-medium text-[#282C3F] outline-none transition placeholder:text-[#B6B8C2] focus:border-[#FF3F6C] focus:ring-4 focus:ring-[#FF3F6C]/10";
export const couponHint = "mt-1 block text-[10.5px] leading-4 text-[#5F636E]";

export function CouponFormSection({
  icon,
  title,
  description,
  children,
  className = "",
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-[10px] border border-[#EAEAEC] bg-[#FCFCFD] p-4 ${className}`}>
      <div className="flex items-start gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#FFF0F4] text-[#C21847]">{icon}</span>
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-extrabold text-[#282C3F]">{title}</h3>
          {description && <p className="mt-0.5 text-[11px] leading-4 text-[#5F636E]">{description}</p>}
        </div>
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function CouponRadioOption({
  checked,
  onChange,
  label,
  note,
  name,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  note?: string;
  name: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-[8px] border p-3 transition ${
        checked ? "border-[#FF3F6C] bg-[#FFF0F4]/60 ring-2 ring-[#FF3F6C]/10" : "border-[#EAEAEC] bg-white hover:border-[#D4D5D9]"
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="mt-0.5 accent-[#FF3F6C]" />
      <span>
        <span className="block text-[12px] font-bold text-[#282C3F]">{label}</span>
        {note && <span className="mt-0.5 block text-[10.5px] leading-4 text-[#5F636E]">{note}</span>}
      </span>
    </label>
  );
}

export function CouponSwitch({
  checked,
  onChange,
  label,
  note,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  note?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 text-left"
    >
      <span>
        <span className="block text-[12px] font-bold text-[#282C3F]">{label}</span>
        {note && <span className="mt-0.5 block text-[10.5px] leading-4 text-[#5F636E]">{note}</span>}
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-[#D61C4E] hover:bg-[#C21847]" : "bg-[#D4D5D9]"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

export type CouponPreviewData = {
  name: string;
  finalCode: string;
  offer: string;
  shippingNote?: string;
  active: boolean;
  dateNote: string;
  limitNote: string;
  scopeNote: string;
  isEditing?: boolean;
};

export function CouponLivePreview({ data }: { data: CouponPreviewData }) {
  return (
    <div className="rounded-[10px] border border-[#FFE1E9] bg-gradient-to-br from-[#FFF0F4] to-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[.1em] text-[#C21847]">
          <Sparkles size={13} aria-hidden /> Live preview
        </p>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${data.active ? "bg-[#E9F8F3] text-[#0b6b56]" : "bg-[#F5F5F6] text-[#535766]"}`}>
          <span className={`status-dot ${data.active ? "bg-[#03A685]" : "bg-[#5F636E]"}`} />
          {data.active ? "Active" : "Draft"}
        </span>
      </div>
      <div className="mt-3 rounded-[10px] border border-dashed border-[#FF3F6C]/40 bg-white p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-extrabold text-[#282C3F]">{data.name.trim() || "Your coupon name"}</p>
            <p className="mt-0.5 font-mono text-[11.5px] font-bold tracking-wide text-[#C21847]">{data.finalCode || "ANAN_YOURCODE"}</p>
          </div>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF0F4] text-[#C21847]">
            <TicketPercent size={18} aria-hidden />
          </span>
        </div>
        <p className="mt-2 text-[12px] font-bold text-[#535766]">{data.offer}</p>
        {data.shippingNote && <p className="mt-0.5 text-[11px] text-[#5F636E]">{data.shippingNote}</p>}
      </div>
      <dl className="mt-3 space-y-1.5 text-[11px] leading-4 text-[#535766]">
        <div className="flex gap-1.5"><dt className="shrink-0 font-bold text-[#282C3F]">When:</dt><dd>{data.dateNote}</dd></div>
        <div className="flex gap-1.5"><dt className="shrink-0 font-bold text-[#282C3F]">Limits:</dt><dd>{data.limitNote}</dd></div>
        <div className="flex gap-1.5"><dt className="shrink-0 font-bold text-[#282C3F]">Works on:</dt><dd>{data.scopeNote}</dd></div>
      </dl>
    </div>
  );
}

export function CouponFormModal({
  title,
  eyebrow,
  onClose,
  onSubmit,
  submitLabel,
  busy,
  cancelLabel = "Cancel",
  children,
  preview,
}: {
  title: string;
  eyebrow: string;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
  submitLabel: string;
  busy: boolean;
  cancelLabel?: string;
  children: ReactNode;
  preview?: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[90] overflow-y-auto bg-[#282C3F]/55 p-3 backdrop-blur-[2px] sm:p-6" role="presentation" onClick={onClose}>
      <form
        onSubmit={onSubmit}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="mx-auto w-full max-w-6xl overflow-hidden rounded-[14px] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-[#282C3F] to-[#3A3F55] px-4 py-4 text-white sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-white/15 text-white">
              <TicketPercent size={20} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-white/70">{eyebrow}</p>
              <h2 className="truncate text-[17px] font-extrabold tracking-[-.3px]">{title}</h2>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
            <X size={17} aria-hidden />
          </button>
        </div>

        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-4">{children}</div>
          <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
            {preview}
            <div className="rounded-[10px] border border-[#EAEAEC] bg-[#FCFCFD] p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#282C3F]">
                <CalendarClock size={14} className="text-[#C21847]" aria-hidden /> Before you save
              </p>
              <p className="mt-1 text-[11px] leading-4 text-[#5F636E]">
                Check the code, dates and limits in the preview. Nothing goes live until you save.
              </p>
            </div>
          </aside>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-[#EAEAEC] bg-white/95 px-4 py-3 backdrop-blur sm:px-5">
          <button type="submit" disabled={busy} className="h-11 rounded-[6px] bg-[#D61C4E] hover:bg-[#C21847] px-6 text-[12.5px] font-extrabold text-white shadow-sm transition hover:bg-[#E6325C] disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? "Saving…" : submitLabel}
          </button>
          <button type="button" onClick={onClose} disabled={busy} className="h-11 rounded-[6px] border border-[#E4E5E9] bg-white px-5 text-[12.5px] font-bold text-[#535766] transition hover:border-[#D4D5D9] disabled:opacity-60">
            {cancelLabel}
          </button>
          <p className="ml-auto hidden text-[11px] text-[#5F636E] sm:block">You can pause a coupon any time. You can delete it if no order used it.</p>
        </div>
      </form>
    </div>
  );
}

export function couponOfferText(input: {
  kind: string;
  value: string;
  buyQuantity: string;
  getQuantity: string;
  getDiscountPercent: string;
  includeShipping: boolean;
  shippingDiscountPercent: string;
}): string {
  if (input.kind === "BUY_X_GET_Y") return `Buy ${input.buyQuantity || "?"} get ${input.getQuantity || "?"} at ${input.getDiscountPercent || "0"}% off`;
  if (input.kind === "PERCENT") return `${input.value || "0"}% off`;
  if (input.kind === "FIXED_PRICE") return `Now ${formatTaka(Math.round(Number(input.value || "0") * 100))}`;
  return `${formatTaka(Math.round(Number(input.value || "0") * 100))} off`;
}

export function couponShippingNote(input: { includeShipping: boolean; shippingDiscountPercent: string }): string | undefined {
  if (!input.includeShipping) return undefined;
  const percent = Number(input.shippingDiscountPercent || "0");
  return percent >= 100 ? "Plus free delivery" : percent > 0 ? `Plus ${percent}% off delivery` : "Plus a delivery discount";
}

export function couponDateNote(input: { startsAt: string; endsAt: string }): string {
  const start = input.startsAt ? "Starts " + new Date(input.startsAt).toLocaleDateString() : "Starts right away";
  const end = input.endsAt ? "ends " + new Date(input.endsAt).toLocaleDateString() : "no expiry date";
  return `${start}, ${end}`;
}

export function couponLimitNote(input: { totalUsageLimit: string; perCustomerLimit: string; maxDiscountTaka?: string }): string {
  const parts: string[] = [];
  const total = Number(input.totalUsageLimit || "0");
  parts.push(total > 0 ? `${total.toLocaleString()} uses in total` : "Unlimited total uses");
  const perUserRaw = input.perCustomerLimit.trim();
  parts.push(perUserRaw === "" || perUserRaw === "0" || perUserRaw === "1" ? (perUserRaw === "1" ? "1 use per customer" : "Unlimited per customer") : `${perUserRaw} uses per customer`);
  if (input.maxDiscountTaka?.trim()) parts.push(`Max discount ${formatTaka(Math.round(Number(input.maxDiscountTaka) * 100))}`);
  return parts.join(" · ");
}

export function couponScopeNote(input: { products: number; categories: number; sellerScoped?: boolean; minRequirement?: string; minOrderTaka?: string; minQuantity?: string }): string {
  const parts: string[] = [];
  if (input.products > 0) parts.push(`${input.products} selected product${input.products === 1 ? "" : "s"}`);
  if (input.categories > 0) parts.push(`${input.categories} selected categor${input.categories === 1 ? "y" : "ies"}`);
  if (!parts.length) parts.push(input.sellerScoped ? "All your products" : "All matching products");
  if (input.minRequirement === "amount" && input.minOrderTaka?.trim()) parts.push(`Minimum order ${formatTaka(Math.round(Number(input.minOrderTaka) * 100))}`);
  if (input.minRequirement === "quantity" && input.minQuantity?.trim()) parts.push(`Minimum ${input.minQuantity} item${Number(input.minQuantity) === 1 ? "" : "s"}`);
  return parts.join(" · ");
}
