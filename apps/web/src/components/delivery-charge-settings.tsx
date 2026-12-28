"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { formatTaka } from "@/lib/format";

/** Delivery-charge governance UI: Admin policy + seller per-store mode.
 *  Errors are field-level: red border + a small fix-it note, no big banner. */

type Policy = {
  sellerOverrideAllowed: boolean; sellerMinFeePaisa: string; sellerMaxFeePaisa: string;
  maxDeliveryFeePaisa: string | null; codFeePaisa: string; freeAboveSubtotalPaisa: string | null;
  includedWeightGrams: number; defaultWeightGrams: number;
  returnSellerFaultPayer: string; returnChangeOfMindPayer: string; isFallback: boolean;
};
type ZoneRate = { division: string; feePaisa: string; freeAboveSubtotalPaisa: string | null; weightFeePerStepPaisa: string; minDays: number; maxDays: number; active: boolean; isFallback: boolean };

const field = "mt-1 h-10 w-full rounded-lg border bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:ring-4 focus:ring-brand-100";
const okBorder = "border-[#EAEAEC] focus:border-brand-400";
const badBorder = "border-rose-500 focus:border-rose-500";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";
const toPaisa = (v: string) => { const n = Number.parseFloat(v.replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? String(Math.round(n * 100)) : null; };
const toTaka = (v: string | null) => (v === null ? "" : String(Number(v) / 100));

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-[11px] font-semibold text-rose-600">{message}</p> : null;
}

export function AdminDeliveryGovernance() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [zones, setZones] = useState<ZoneRate[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [zoneDrafts, setZoneDrafts] = useState<Record<string, { fee: string; weight: string }>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/delivery/charge-policy", { cache: "no-store" });
    if (res.status === 401) { window.location.assign("/admin/login"); return; }
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load delivery policy.");
    const p = payload.policy as Policy;
    setPolicy(p);
    setZones(payload.zoneRates ?? []);
    setDraft({
      sellerMinFeePaisa: toTaka(p.sellerMinFeePaisa), sellerMaxFeePaisa: toTaka(p.sellerMaxFeePaisa),
      maxDeliveryFeePaisa: toTaka(p.maxDeliveryFeePaisa), codFeePaisa: toTaka(p.codFeePaisa),
      freeAboveSubtotalPaisa: toTaka(p.freeAboveSubtotalPaisa),
      includedWeightGrams: String(p.includedWeightGrams), defaultWeightGrams: String(p.defaultWeightGrams),
      returnSellerFaultPayer: p.returnSellerFaultPayer, returnChangeOfMindPayer: p.returnChangeOfMindPayer,
      sellerOverrideAllowed: p.sellerOverrideAllowed ? "yes" : "no",
    });
    setZoneDrafts(Object.fromEntries((payload.zoneRates ?? []).map((z: ZoneRate) => [z.division, { fee: toTaka(z.feePaisa), weight: toTaka(z.weightFeePerStepPaisa) }])));
  }, []);

  useEffect(() => { void load().catch(() => setErrors({ form: "Unable to load delivery policy. Refresh and try again." })); }, [load]);

  async function save() {
    if (!policy) return;
    const nextErrors: Record<string, string> = {};
    const money = (key: string, required: boolean) => {
      const raw = (draft[key] ?? "").trim();
      if (!raw) { if (required) nextErrors[key] = "Enter an amount in taka."; return null; }
      const value = toPaisa(raw);
      if (value === null) nextErrors[key] = "Enter a number, for example 60.";
      return value;
    };
    const body = {
      sellerOverrideAllowed: draft.sellerOverrideAllowed === "yes",
      sellerMinFeePaisa: money("sellerMinFeePaisa", true),
      sellerMaxFeePaisa: money("sellerMaxFeePaisa", true),
      maxDeliveryFeePaisa: money("maxDeliveryFeePaisa", false),
      codFeePaisa: money("codFeePaisa", true) ?? "0",
      freeAboveSubtotalPaisa: money("freeAboveSubtotalPaisa", false),
      includedWeightGrams: Number(draft.includedWeightGrams) || 0,
      defaultWeightGrams: Number(draft.defaultWeightGrams) || 0,
      returnSellerFaultPayer: draft.returnSellerFaultPayer,
      returnChangeOfMindPayer: draft.returnChangeOfMindPayer,
    };
    if (body.sellerMinFeePaisa && body.sellerMaxFeePaisa && BigInt(body.sellerMinFeePaisa) > BigInt(body.sellerMaxFeePaisa)) {
      nextErrors.sellerMinFeePaisa = "Minimum cannot be more than the maximum.";
    }
    if (!body.defaultWeightGrams) nextErrors.defaultWeightGrams = "Enter the assumed weight in grams, for example 500.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/delivery/charge-policy", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) { setErrors({ [payload.field ?? "form"]: payload.message || "Policy was not saved." }); return; }
      for (const zone of zones) {
        const zd = zoneDrafts[zone.division];
        if (!zd) continue;
        const zres = await fetch(`/api/admin/delivery/rates/${zone.division}`, {
          method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ feePaisa: toPaisa(zd.fee) ?? zone.feePaisa, weightFeePerStepPaisa: toPaisa(zd.weight) ?? "0" }),
        });
        if (!zres.ok) { setErrors({ form: `Zone ${zone.division} was not saved.` }); return; }
      }
      toast("Delivery charge policy saved.");
      await load();
    } finally { setBusy(false); }
  }

  if (!policy) return <p className="text-sm text-[#535766]">Loading delivery charge policy…</p>;
  const moneyField = (key: string, label: string, hint: string) => (
    <label key={key} className={labelClass}>{label}
      <input value={draft[key] ?? ""} onChange={(e) => setDraft((c) => ({ ...c, [key]: e.target.value }))}
        className={`${field} ${errors[key] ? badBorder : okBorder}`} inputMode="decimal" aria-invalid={Boolean(errors[key])} />
      <span className="mt-0.5 block text-[10.5px] font-normal text-[#94969F]">{hint}</span>
      <FieldError message={errors[key]} />
    </label>
  );

  return (
    <div className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFBFC] p-4">
      <h3 className="text-[13.5px] font-extrabold text-[#282C3F]">Delivery charge governance — ডেলিভারি চার্জ কে ঠিক করবে</h3>
      <p className="mt-1 text-[12px] text-[#535766]">
        Admin sets zones, base charge, weight charge, free threshold, cap, COD fee and seller bounds.
        {policy.isFallback && " Showing editable defaults (inside Dhaka ৳60, outside ৳120, +৳20/kg over 1kg, free ≥৳1,000) — save to store your own values."}
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {zones.map((zone) => (
          <div key={zone.division} className="rounded-[4px] border border-[#EAEAEC] bg-white p-3">
            <p className="text-[12.5px] font-extrabold text-[#282C3F]">{zone.division === "INSIDE_DHAKA" ? "Inside Dhaka (ঢাকার ভিতরে)" : "Outside Dhaka (ঢাকার বাইরে)"}{zone.isFallback ? " · default" : ""}</p>
            <label className={`${labelClass} mt-2`}>Base charge (৳, first {policy.includedWeightGrams}g included)
              <input value={zoneDrafts[zone.division]?.fee ?? ""} onChange={(e) => setZoneDrafts((c) => ({ ...c, [zone.division]: { ...c[zone.division], fee: e.target.value } }))} className={`${field} ${okBorder}`} inputMode="decimal" />
            </label>
            <label className={`${labelClass} mt-2`}>Extra per 500g over included (৳)
              <input value={zoneDrafts[zone.division]?.weight ?? ""} onChange={(e) => setZoneDrafts((c) => ({ ...c, [zone.division]: { ...c[zone.division], weight: e.target.value } }))} className={`${field} ${okBorder}`} inputMode="decimal" />
            </label>
          </div>
        ))}
        <label className={labelClass}>Sellers may set own delivery charge?
          <select value={draft.sellerOverrideAllowed} onChange={(e) => setDraft((c) => ({ ...c, sellerOverrideAllowed: e.target.value }))} className={`${field} ${okBorder}`}>
            <option value="yes">Yes, within bounds below</option>
            <option value="no">No — platform rate for everyone</option>
          </select>
        </label>
        {moneyField("sellerMinFeePaisa", "Seller charge minimum (৳)", "Lowest flat rate a seller may set.")}
        {moneyField("sellerMaxFeePaisa", "Seller charge maximum (৳)", "Highest flat rate a seller may set.")}
        {moneyField("freeAboveSubtotalPaisa", "Free delivery above (৳, blank = off)", "Per seller shipment; ANAN bears it.")}
        {moneyField("maxDeliveryFeePaisa", "Max delivery charge cap (৳, blank = none)", "Customer never pays more per shipment.")}
        {moneyField("codFeePaisa", "COD fee per shipment (৳)", "Added for cash on delivery; free delivery does not waive it.")}
        <label className={labelClass}>Included weight (grams)
          <input value={draft.includedWeightGrams ?? ""} onChange={(e) => setDraft((c) => ({ ...c, includedWeightGrams: e.target.value }))} className={`${field} ${errors.includedWeightGrams ? badBorder : okBorder}`} inputMode="numeric" />
          <FieldError message={errors.includedWeightGrams} />
        </label>
        <label className={labelClass}>Default product weight (grams)
          <input value={draft.defaultWeightGrams ?? ""} onChange={(e) => setDraft((c) => ({ ...c, defaultWeightGrams: e.target.value }))} className={`${field} ${errors.defaultWeightGrams ? badBorder : okBorder}`} inputMode="numeric" />
          <span className="mt-0.5 block text-[10.5px] font-normal text-[#94969F]">Used when a product has no weight; seller is prompted to add it.</span>
          <FieldError message={errors.defaultWeightGrams} />
        </label>
        <label className={labelClass}>Return delivery paid by — seller fault / damaged
          <select value={draft.returnSellerFaultPayer} onChange={(e) => setDraft((c) => ({ ...c, returnSellerFaultPayer: e.target.value }))} className={`${field} ${okBorder}`}>
            <option value="SELLER">Seller</option><option value="PLATFORM">ANAN</option><option value="CUSTOMER">Customer</option>
          </select>
        </label>
        <label className={labelClass}>Return delivery paid by — change of mind
          <select value={draft.returnChangeOfMindPayer} onChange={(e) => setDraft((c) => ({ ...c, returnChangeOfMindPayer: e.target.value }))} className={`${field} ${okBorder}`}>
            <option value="CUSTOMER">Customer</option><option value="SELLER">Seller</option><option value="PLATFORM">ANAN</option>
          </select>
        </label>
      </div>
      <FieldError message={errors.form} />
      <button type="button" disabled={busy} onClick={() => void save()} className="mt-4 h-10 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50">
        {busy ? "Saving…" : "Save delivery policy"}
      </button>
    </div>
  );
}

export function SellerDeliveryCharge() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [mode, setMode] = useState("PLATFORM");
  const [inside, setInside] = useState("");
  const [outside, setOutside] = useState("");
  const [freeAbove, setFreeAbove] = useState("");
  const [missingWeight, setMissingWeight] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/seller/delivery/charge-setting", { cache: "no-store" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load delivery setting.");
    setPolicy(payload.policy);
    setMode(payload.setting.mode);
    setInside(toTaka(payload.setting.insideDhakaFeePaisa));
    setOutside(toTaka(payload.setting.outsideDhakaFeePaisa));
    setFreeAbove(toTaka(payload.setting.freeAbovePaisa));
    setMissingWeight(payload.productsMissingWeight ?? 0);
  }, []);
  useEffect(() => { void load().catch(() => setErrors({ form: "Unable to load your delivery setting. Refresh and try again." })); }, [load]);

  async function save() {
    if (!policy) return;
    const next: Record<string, string> = {};
    const min = Number(policy.sellerMinFeePaisa) / 100;
    const max = Number(policy.sellerMaxFeePaisa) / 100;
    const checkFlat = (key: string, value: string, label: string) => {
      const n = Number.parseFloat(value);
      if (!value.trim() || !Number.isFinite(n)) next[key] = `Enter your ${label} charge in taka.`;
      else if (n < min) next[key] = `Minimum allowed is ৳${min}.`;
      else if (n > max) next[key] = `Maximum allowed is ৳${max}.`;
    };
    if (mode === "OWN_FLAT") { checkFlat("insideDhakaFeePaisa", inside, "inside-Dhaka"); checkFlat("outsideDhakaFeePaisa", outside, "outside-Dhaka"); }
    if (mode === "FREE_ABOVE" && !(Number.parseFloat(freeAbove) > 0)) next.freeAbovePaisa = "Enter the amount above which delivery is free.";
    if (mode !== "PLATFORM" && !policy.sellerOverrideAllowed) next.mode = "ANAN admin has turned off seller overrides.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/seller/delivery/charge-setting", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode,
          insideDhakaFeePaisa: mode === "OWN_FLAT" ? toPaisa(inside) : null,
          outsideDhakaFeePaisa: mode === "OWN_FLAT" ? toPaisa(outside) : null,
          freeAbovePaisa: mode === "FREE_ABOVE" ? toPaisa(freeAbove) : null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) { setErrors({ [payload.field ?? "form"]: payload.message || "Setting was not saved." }); return; }
      toast("Delivery charge setting saved.");
      await load();
    } finally { setBusy(false); }
  }

  if (!policy) return <p className="text-sm text-[#535766]">Loading delivery charge setting…</p>;
  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5" aria-labelledby="seller-delivery-charge">
      <h2 id="seller-delivery-charge" className="text-[15px] font-extrabold text-[#282C3F]">Your delivery charge — আপনার ডেলিভারি চার্জ</h2>
      <p className="mt-1 text-[12px] text-[#535766]">
        Choose how customers pay delivery for your store. ANAN bounds: {formatTaka(policy.sellerMinFeePaisa)}–{formatTaka(policy.sellerMaxFeePaisa)}.
        If you charge less than the platform rate or give free delivery, you bear the difference — it shows in your finance.
      </p>
      {missingWeight > 0 && (
        <p className="mt-3 rounded-[4px] border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-800">
          {missingWeight} approved product(s) have no weight. ANAN assumes {policy.defaultWeightGrams}g each — add the real weight in Product Studio so customers are charged correctly.
        </p>
      )}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className={labelClass}>Delivery mode
          <select value={mode} onChange={(e) => setMode(e.target.value)} className={`${field} ${errors.mode ? badBorder : okBorder}`} aria-invalid={Boolean(errors.mode)}>
            <option value="PLATFORM">Platform rate (ANAN decides)</option>
            <option value="OWN_FLAT">My own flat rate per zone</option>
            <option value="FREE">Free delivery — I bear it</option>
            <option value="FREE_ABOVE">Free above an order amount — I bear it</option>
          </select>
          <FieldError message={errors.mode} />
        </label>
        {mode === "OWN_FLAT" && (
          <>
            <label className={labelClass}>Inside Dhaka (৳)
              <input value={inside} onChange={(e) => setInside(e.target.value)} className={`${field} ${errors.insideDhakaFeePaisa ? badBorder : okBorder}`} inputMode="decimal" aria-invalid={Boolean(errors.insideDhakaFeePaisa)} />
              <FieldError message={errors.insideDhakaFeePaisa} />
            </label>
            <label className={labelClass}>Outside Dhaka (৳)
              <input value={outside} onChange={(e) => setOutside(e.target.value)} className={`${field} ${errors.outsideDhakaFeePaisa ? badBorder : okBorder}`} inputMode="decimal" aria-invalid={Boolean(errors.outsideDhakaFeePaisa)} />
              <FieldError message={errors.outsideDhakaFeePaisa} />
            </label>
          </>
        )}
        {mode === "FREE_ABOVE" && (
          <label className={labelClass}>Free delivery above (৳)
            <input value={freeAbove} onChange={(e) => setFreeAbove(e.target.value)} className={`${field} ${errors.freeAbovePaisa ? badBorder : okBorder}`} inputMode="decimal" aria-invalid={Boolean(errors.freeAbovePaisa)} />
            <FieldError message={errors.freeAbovePaisa} />
          </label>
        )}
      </div>
      <FieldError message={errors.form} />
      <button type="button" disabled={busy} onClick={() => void save()} className="mt-4 h-10 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50">
        {busy ? "Saving…" : "Save delivery charge"}
      </button>
    </section>
  );
}
