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

const field = "mt-1 h-10 w-full rounded-xl border border-[#ECEFF4] bg-[#FCFCFD] px-3 text-[12.5px] text-[#2F3442] outline-none transition focus:border-[#FFB7C9] focus:bg-white focus:ring-4 focus:ring-[#FFF5F8]";
const cardLabel = "text-[10px] font-bold uppercase tracking-[.08em] text-[#9AA0AE]";

export function PreOrderQuickSetup({
  draft,
  onChange,
}: {
  draft: PreOrderDraft;
  onChange: (next: PreOrderDraft) => void;
}) {
  const set = <K extends keyof PreOrderDraft>(key: K, value: PreOrderDraft[K]) => onChange({ ...draft, [key]: value });

  return (
    <section className={`mt-5 overflow-hidden rounded-[4px] border bg-white transition-colors ${draft.enabled ? "border-[#FBE3EA] bg-[#FFFCFD]" : "border-[#EFF1F6]"}`}>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#33384A]">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[#FFF1F5] text-[#D2406B]"><CalendarClock size={14} aria-hidden /></span>
            Enable Pre-order
          </h2>
          <p className="mt-2 max-w-xl text-[11.5px] leading-5 text-[#7C8291]">
            The same listing becomes a pre-order product. Customers reserve instead of using Add to Cart.
            You choose the advance — nothing, part, or the full price. ANAN Admin only approves the campaign.
          </p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 self-start rounded-full border border-[#EDF0F5] bg-white px-3 py-1.5 text-[11.5px] font-bold text-[#5F6472] sm:self-center">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) => set("enabled", event.target.checked)}
            className="relative h-4 w-8 appearance-none rounded-full bg-[#E3E6EC] transition before:absolute before:top-0.5 before:left-0.5 before:h-3 before:w-3 before:rounded-full before:bg-white before:transition-all checked:bg-[#FF7A9C] checked:before:left-[18px]"
          />
          {draft.enabled ? "On" : "Off"}
        </label>
      </div>

      {draft.enabled && (
        <div className="space-y-4 border-t border-[#F4F5F9] p-4 sm:p-5">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {([
              ["NONE", "No advance", "৳0 now"],
              ["PERCENT", "Partial advance", "A share of the price"],
              ["FIXED", "Fixed advance", "A set amount per unit"],
            ] as const).map(([value, title, detail]) => (
              <button
                key={value}
                type="button"
                onClick={() => set("advanceType", value)}
                className={`rounded-xl border p-3 text-left transition ${draft.advanceType === value ? "border-[#FFB7C9] bg-[#FFF6F9] shadow-[0_1px_2px_rgba(255,92,134,.08)]" : "border-[#EFF1F6] bg-white hover:border-[#F5D6DF]"}`}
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
                  className={`h-8 rounded-lg border px-3 text-[11.5px] font-bold transition ${draft.advancePercent === value ? "border-[#FFB7C9] bg-[#FFF6F9] text-[#C2456B]" : "border-[#EFF1F6] text-[#6E7484] hover:border-[#F5D6DF]"}`}
                >
                  {value}%
                </button>
              ))}
              <input
                value={draft.advancePercent}
                onChange={(event) => set("advancePercent", event.target.value)}
                inputMode="numeric"
                aria-label="Advance percent"
                className="h-8 w-16 rounded-lg border border-[#ECEFF4] bg-[#FCFCFD] px-2 text-[11.5px] text-[#2F3442] outline-none focus:border-[#FFB7C9]"
              />
            </div>
          )}

          {draft.advanceType === "FIXED" && (
            <label className="block max-w-[220px]">
              <span className={cardLabel}>Advance per unit (৳)</span>
              <input value={draft.advanceTaka} onChange={(event) => set("advanceTaka", event.target.value)} inputMode="decimal" placeholder="e.g. 500" className={field} />
            </label>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label><span className={cardLabel}>Pre-order starts</span><input type="date" value={draft.startAt} onChange={(event) => set("startAt", event.target.value)} className={field} /></label>
            <label><span className={cardLabel}>Pre-order ends</span><input type="date" value={draft.endAt} onChange={(event) => set("endAt", event.target.value)} className={field} /></label>
            <label><span className={cardLabel}>Stock expected</span><input type="date" value={draft.expectedStockArrival} onChange={(event) => set("expectedStockArrival", event.target.value)} className={field} /></label>
            <label><span className={cardLabel}>Delivery from</span><input type="date" value={draft.expectedDeliveryFrom} onChange={(event) => set("expectedDeliveryFrom", event.target.value)} className={field} /></label>
            <label><span className={cardLabel}>Delivery to</span><input type="date" value={draft.expectedDeliveryTo} onChange={(event) => set("expectedDeliveryTo", event.target.value)} className={field} /></label>
            <label><span className={cardLabel}>Target quantity</span><input value={draft.targetQuantity} onChange={(event) => set("targetQuantity", event.target.value)} inputMode="numeric" placeholder="optional" className={field} /></label>
            <label><span className={cardLabel}>Minimum per customer</span><input value={draft.minQuantity} onChange={(event) => set("minQuantity", event.target.value)} inputMode="numeric" placeholder="optional" className={field} /></label>
            <label><span className={cardLabel}>Maximum per customer</span><input value={draft.maxQuantity} onChange={(event) => set("maxQuantity", event.target.value)} inputMode="numeric" placeholder="optional" className={field} /></label>
          </div>

          <label className="block">
            <span className={cardLabel}>Pre-order description</span>
            <textarea value={draft.description} onChange={(event) => set("description", event.target.value)} rows={3} placeholder="Why is this product on pre-order? When does it arrive?" className="mt-1 w-full rounded-xl border border-[#ECEFF4] bg-[#FCFCFD] p-3 text-[12.5px] text-[#2F3442] outline-none transition focus:border-[#FFB7C9] focus:bg-white focus:ring-4 focus:ring-[#FFF5F8]" />
          </label>
          <label className="block">
            <span className={cardLabel}>Terms &amp; conditions</span>
            <textarea value={draft.terms} onChange={(event) => set("terms", event.target.value)} rows={3} placeholder="Cancellation, allocation and refund terms shown to every customer." className="mt-1 w-full rounded-xl border border-[#ECEFF4] bg-[#FCFCFD] p-3 text-[12.5px] text-[#2F3442] outline-none transition focus:border-[#FFB7C9] focus:bg-white focus:ring-4 focus:ring-[#FFF5F8]" />
          </label>
          <p className="rounded-xl bg-[#F8F9FC] px-3 py-2.5 text-[11px] leading-5 text-[#8C92A0]">
            The campaign opens right away if your store is verified. Otherwise ANAN Admin approves it first.
            Dates stay fixed once customers reserve; later changes go through Admin.
          </p>
        </div>
      )}
    </section>
  );
}
