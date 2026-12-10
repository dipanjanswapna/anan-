"use client";

import { CalendarClock } from "lucide-react";

export type PreOrderDraft = {
  enabled: boolean;
  advanceType: "NONE" | "PERCENT" | "FIXED";
  advancePercent: string;
  advanceTaka: string;
  startAt: string;
  endAt: string;
  expectedStockArrival: string;
  expectedDeliveryFrom: string;
  expectedDeliveryTo: string;
  minQuantity: string;
  maxQuantity: string;
  targetQuantity: string;
  description: string;
  terms: string;
};

export const emptyPreOrderDraft = (): PreOrderDraft => ({
  enabled: false,
  advanceType: "NONE",
  advancePercent: "50",
  advanceTaka: "",
  startAt: new Date().toISOString().slice(0, 10),
  endAt: "",
  expectedStockArrival: "",
  expectedDeliveryFrom: "",
  expectedDeliveryTo: "",
  minQuantity: "",
  maxQuantity: "",
  targetQuantity: "",
  description: "",
  terms: "",
});

/** Turns the quick form into the API settings payload. Dates are day-precise. */
export function preOrderSettingsPayload(draft: PreOrderDraft) {
  const day = (value: string, endOfDay = false) =>
    value ? new Date(value + "T" + (endOfDay ? "23:59:59" : "09:00:00")).toISOString() : null;
  const toInt = (value: string) => (value.trim() ? Number(value) : null);
  return {
    enabled: true,
    startAt: day(draft.startAt) ?? new Date().toISOString(),
    endAt: day(draft.endAt, true),
    expectedStockArrival: day(draft.expectedStockArrival),
    expectedDeliveryFrom: day(draft.expectedDeliveryFrom),
    expectedDeliveryTo: day(draft.expectedDeliveryTo, true),
    minQuantity: toInt(draft.minQuantity),
    maxQuantity: toInt(draft.maxQuantity),
    targetQuantity: toInt(draft.targetQuantity),
    advanceType: draft.advanceType,
    advancePercent: draft.advanceType === "PERCENT" ? toInt(draft.advancePercent) ?? 50 : null,
    advancePaisa: draft.advanceType === "FIXED" ? Math.round(Number(draft.advanceTaka || 0) * 100) || null : null,
    balanceDueTiming: "ON_STOCK_ARRIVAL" as const,
    description: draft.description.trim() || null,
    terms: draft.terms.trim() || null,
  };
}

const field = "h-9 w-full rounded-lg border border-[#D4D5D9] px-2.5 text-[12px] text-[#282C3F] outline-none focus:border-brand-500";
const cardLabel = "text-[10px] font-bold uppercase tracking-[.08em] text-[#94969F]";

export function PreOrderQuickSetup({
  draft,
  onChange,
}: {
  draft: PreOrderDraft;
  onChange: (next: PreOrderDraft) => void;
}) {
  const set = <K extends keyof PreOrderDraft>(key: K, value: PreOrderDraft[K]) => onChange({ ...draft, [key]: value });

  return (
    <section className="mt-5 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#282C3F]">
            <CalendarClock size={15} className="text-brand-600" aria-hidden /> Enable Pre-order
          </h2>
          <p className="mt-1 max-w-xl text-[11.5px] leading-5 text-[#535766]">
            The same listing becomes a pre-order product. Customers reserve instead of using Add to Cart.
            You choose the advance — nothing, part, or the full price. ANAN Admin only approves the campaign.
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[12px] font-bold text-[#282C3F]">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) => set("enabled", event.target.checked)}
            className="h-4 w-8 appearance-none rounded-full bg-[#D4D5D9] transition checked:bg-brand-600"
          />
          {draft.enabled ? "On" : "Off"}
        </label>
      </div>

      {draft.enabled && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {([
              ["NONE", "No advance", "৳0 now"],
              ["PERCENT", "Partial advance", "A share of the price"],
              ["FIXED", "Fixed advance", "A set amount per unit"],
            ] as const).map(([value, title, detail]) => (
              <button
                key={value}
                type="button"
                onClick={() => set("advanceType", value)}
                className={`rounded-xl border p-3 text-left ${draft.advanceType === value ? "border-brand-600 bg-[#FFF0F4]" : "border-[#EAEAEC] bg-white"}`}
              >
                <p className="text-[12px] font-bold text-[#282C3F]">{title}</p>
                <p className="text-[10.5px] text-[#94969F]">{detail}</p>
              </button>
            ))}
          </div>

          {draft.advanceType === "PERCENT" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className={cardLabel}>Advance percent</span>
              {["20", "30", "50", "75", "100"].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => set("advancePercent", value)}
                  className={`h-8 rounded-lg border px-3 text-[11.5px] font-bold ${draft.advancePercent === value ? "border-brand-600 bg-[#FFF0F4] text-brand-700" : "border-[#EAEAEC] text-[#535766]"}`}
                >
                  {value}%
                </button>
              ))}
              <input
                value={draft.advancePercent}
                onChange={(event) => set("advancePercent", event.target.value)}
                inputMode="numeric"
                aria-label="Advance percent"
                className="h-8 w-16 rounded-lg border border-[#D4D5D9] px-2 text-[11.5px]"
              />
            </div>
          )}

          {draft.advanceType === "FIXED" && (
            <label className="block max-w-[220px]">
              <span className={cardLabel}>Advance per unit (৳)</span>
              <input value={draft.advanceTaka} onChange={(event) => set("advanceTaka", event.target.value)} inputMode="decimal" placeholder="e.g. 500" className={`${field} mt-1`} />
            </label>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label><span className={cardLabel}>Pre-order starts</span><input type="date" value={draft.startAt} onChange={(event) => set("startAt", event.target.value)} className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Pre-order ends</span><input type="date" value={draft.endAt} onChange={(event) => set("endAt", event.target.value)} className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Stock expected</span><input type="date" value={draft.expectedStockArrival} onChange={(event) => set("expectedStockArrival", event.target.value)} className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Delivery from</span><input type="date" value={draft.expectedDeliveryFrom} onChange={(event) => set("expectedDeliveryFrom", event.target.value)} className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Delivery to</span><input type="date" value={draft.expectedDeliveryTo} onChange={(event) => set("expectedDeliveryTo", event.target.value)} className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Target quantity</span><input value={draft.targetQuantity} onChange={(event) => set("targetQuantity", event.target.value)} inputMode="numeric" placeholder="optional" className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Minimum per customer</span><input value={draft.minQuantity} onChange={(event) => set("minQuantity", event.target.value)} inputMode="numeric" placeholder="optional" className={`${field} mt-1`} /></label>
            <label><span className={cardLabel}>Maximum per customer</span><input value={draft.maxQuantity} onChange={(event) => set("maxQuantity", event.target.value)} inputMode="numeric" placeholder="optional" className={`${field} mt-1`} /></label>
          </div>

          <label className="block">
            <span className={cardLabel}>Pre-order description</span>
            <textarea value={draft.description} onChange={(event) => set("description", event.target.value)} rows={3} placeholder="Why is this product on pre-order? When does it arrive?" className="mt-1 w-full rounded-lg border border-[#D4D5D9] p-2.5 text-[12px] outline-none focus:border-brand-500" />
          </label>
          <label className="block">
            <span className={cardLabel}>Terms &amp; conditions</span>
            <textarea value={draft.terms} onChange={(event) => set("terms", event.target.value)} rows={3} placeholder="Cancellation, allocation and refund terms shown to every customer." className="mt-1 w-full rounded-lg border border-[#D4D5D9] p-2.5 text-[12px] outline-none focus:border-brand-500" />
          </label>
          <p className="text-[11px] text-[#94969F]">
            The campaign opens right away if your store is verified. Otherwise ANAN Admin approves it first.
            Dates stay fixed once customers reserve; later changes go through Admin.
          </p>
        </div>
      )}
    </section>
  );
}
