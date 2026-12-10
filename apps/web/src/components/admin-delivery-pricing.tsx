"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, Plus, Truck } from "lucide-react";
import { formatTaka } from "@/lib/format";

type Rate = {
  id: string;
  division: string;
  feePaisa: string;
  freeAboveSubtotalPaisa: string | null;
  weightFeePerStepPaisa: string;
  minDays: number;
  maxDays: number;
  active: boolean;
};

type RuleTarget = { kind: string; targetId: string; mode: string };
type Rule = {
  id: string;
  name: string;
  kind: string;
  scope: string;
  funding: string;
  sellerSharePercent: number | null;
  thresholdPaisa: string | null;
  minQuantity: number;
  minOrderPaisa: string | null;
  maxSubsidyPaisa: string | null;
  divisions: string[];
  sellerId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  status?: string;
  targets: RuleTarget[];
};

const field = "mt-1 h-10 w-full rounded-lg border border-[#e8e1f0] bg-white px-3 text-[12.5px] text-[#302344] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";
const takaToPaisa = (value: string) => {
  const cleaned = value.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const taka = Number.parseFloat(cleaned);
  return Number.isFinite(taka) ? String(Math.round(taka * 100)) : null;
};
const paisaToTaka = (value: string | null) => (value === null ? "" : String(Number(value) / 100));

export function AdminDeliveryPricing() {
  const [rates, setRates] = useState<Rate[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [tab, setTab] = useState<"rates" | "min" | "product" | "shipments">("rates");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [shipments, setShipments] = useState<Record<string, unknown>[]>([]);

  // Zone rate drafts.
  const [rateDrafts, setRateDrafts] = useState<Record<string, { fee: string; freeAbove: string; weight: string; minDays: string; maxDays: string; active: boolean }>>({});
  // New rule form.
  const [name, setName] = useState("");
  const [threshold, setThreshold] = useState("");
  const [maxSubsidy, setMaxSubsidy] = useState("");
  const [funding, setFunding] = useState<"PLATFORM" | "SELLER" | "SHARED">("PLATFORM");
  const [sellerShare, setSellerShare] = useState("50");
  const [scope, setScope] = useState<"WHOLE_SHIPMENT" | "ELIGIBLE_SHARE">("ELIGIBLE_SHARE");
  const [minQuantity, setMinQuantity] = useState("1");
  const [productIds, setProductIds] = useState("");
  const [categoryIds, setCategoryIds] = useState("");
  const [divisions, setDivisions] = useState("");

  const load = useCallback(async () => {
    const [rateRes, ruleRes] = await Promise.all([
      fetch("/api/admin/delivery/rates", { cache: "no-store" }),
      fetch("/api/admin/delivery/promotions", { cache: "no-store" }),
    ]);
    if (rateRes.status === 401 || ruleRes.status === 401) {
      window.location.assign("/admin/login");
      return;
    }
    const ratePayload = await rateRes.json().catch(() => ({}));
    const rulePayload = await ruleRes.json().catch(() => ({}));
    if (!rateRes.ok) throw new Error(ratePayload.message || "Unable to load delivery rates.");
    if (!ruleRes.ok) throw new Error(rulePayload.message || "Unable to load free-delivery rules.");
    const nextRates = (ratePayload.rates ?? []) as Rate[];
    setRates(nextRates);
    setRateDrafts(Object.fromEntries(nextRates.map((rate) => [rate.division, {
      fee: paisaToTaka(rate.feePaisa),
      freeAbove: paisaToTaka(rate.freeAboveSubtotalPaisa),
      weight: paisaToTaka(rate.weightFeePerStepPaisa),
      minDays: String(rate.minDays),
      maxDays: String(rate.maxDays),
      active: rate.active,
    }])));
    setRules((rulePayload.rules ?? []) as Rule[]);
  }, []);

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load delivery pricing."));
  }, [load]);

  async function saveRate(division: string) {
    const draft = rateDrafts[division];
    if (!draft) return;
    setBusy(`rate-${division}`);
    setError(""); setNotice("");
    try {
      const body: Record<string, unknown> = {
        feePaisa: takaToPaisa(draft.fee),
        weightFeePerStepPaisa: takaToPaisa(draft.weight) ?? "0",
        minDays: Number(draft.minDays) || 0,
        maxDays: Number(draft.maxDays) || 0,
        active: draft.active,
        freeAboveSubtotalPaisa: draft.freeAbove.trim() ? takaToPaisa(draft.freeAbove) : null,
      };
      const response = await fetch(`/api/admin/delivery/rates/${encodeURIComponent(division)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The zone rate was not saved.");
      setNotice(`Zone ${division} updated.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The zone rate was not saved.");
    } finally { setBusy(""); }
  }

  async function createRule(kind: "MIN_ORDER" | "PRODUCT") {
    setBusy("rule");
    setError(""); setNotice("");
    try {
      const targets: RuleTarget[] = [];
      for (const id of productIds.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean)) targets.push({ kind: "PRODUCT", targetId: id, mode: "INCLUDE" });
      for (const id of categoryIds.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean)) targets.push({ kind: "CATEGORY", targetId: id, mode: "INCLUDE" });
      const body: Record<string, unknown> = {
        name: name || (kind === "MIN_ORDER" ? "Free delivery over threshold" : "Product free delivery"),
        kind,
        scope: kind === "MIN_ORDER" ? "WHOLE_SHIPMENT" : scope,
        funding,
        sellerSharePercent: funding === "SHARED" ? Number(sellerShare) || 50 : undefined,
        maxSubsidyPaisa: maxSubsidy.trim() ? takaToPaisa(maxSubsidy) : undefined,
        divisions: divisions.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean),
        targets,
      };
      if (kind === "MIN_ORDER") body.thresholdPaisa = takaToPaisa(threshold);
      else body.minQuantity = Number(minQuantity) || 1;
      const response = await fetch(kind === "PRODUCT" ? "/api/admin/delivery/product-rules" : "/api/admin/delivery/promotions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The free-delivery rule was not created.");
      setNotice("Free-delivery rule created.");
      setName(""); setThreshold(""); setMaxSubsidy(""); setProductIds(""); setCategoryIds(""); setDivisions("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The free-delivery rule was not created.");
    } finally { setBusy(""); }
  }

  async function setRuleStatus(rule: Rule, status: string) {
    setBusy(rule.id);
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/delivery/promotions/${rule.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, isActive: status === "ACTIVE" ? true : rule.isActive }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The rule was not updated.");
      setNotice(status === "ACTIVE" ? "Seller offer approved. It now prices at checkout." : status === "REJECTED" ? "Seller offer rejected." : "Rule updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The rule was not updated.");
    } finally { setBusy(""); }
  }

  async function toggleRule(rule: Rule) {
    setBusy(rule.id);
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/delivery/promotions/${rule.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The rule was not updated.");
      setNotice(rule.isActive ? "Rule paused." : "Rule activated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The rule was not updated.");
    } finally { setBusy(""); }
  }

  async function loadShipments() {
    setBusy("shipments");
    setError("");
    try {
      const response = await fetch("/api/admin/delivery/shipments", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to load shipments.");
      setShipments((payload.shipments ?? []) as Record<string, unknown>[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load shipments.");
    } finally { setBusy(""); }
  }

  const minRules = rules.filter((rule) => rule.kind === "MIN_ORDER");
  const productRules = rules.filter((rule) => rule.kind === "PRODUCT");

  return (
    <section className="rounded-2xl border border-[#eee6f7] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#302344]"><Truck size={17} className="text-brand-600" /> Delivery pricing &amp; free delivery</h2>
          <p className="mt-1 text-[12px] text-[#7b6d8c]">Zone fees, weight steps and all three free-delivery types. Checkout prices every shipment on the server.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([["rates", "Zone rates"], ["min", "Minimum order"], ["product", "Product-based"], ["shipments", "Shipments"]] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => { setTab(key); if (key === "shipments") void loadShipments(); }}
              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${tab === key ? "bg-brand-600 text-white" : "bg-[#f6f0fb] text-[#5e526d]"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}

      {tab === "rates" && (
        <div className="mt-5 space-y-3">
          {rates.map((rate) => {
            const draft = rateDrafts[rate.division];
            if (!draft) return null;
            return (
              <div key={rate.id} className="grid gap-3 rounded-xl border border-[#eee6f7] p-4 md:grid-cols-7">
                <div>
                  <span className={labelClass}>Zone</span>
                  <p className="mt-2 text-[13px] font-bold text-[#302344]">{rate.division}</p>
                  <p className="text-[11px] text-[#7b6d8c]">{formatTaka(rate.feePaisa)} base</p>
                </div>
                {([["fee", "Delivery fee (৳)"], ["freeAbove", "Free above (৳, blank = off)"], ["weight", "Per 500g step (৳)"]] as const).map(([key, label]) => (
                  <label key={key} className={labelClass}>{label}
                    <input value={draft[key]} onChange={(e) => setRateDrafts((c) => ({ ...c, [rate.division]: { ...draft, [key]: e.target.value } }))} className={field} inputMode="decimal" />
                  </label>
                ))}
                <label className={labelClass}>Min days<input value={draft.minDays} onChange={(e) => setRateDrafts((c) => ({ ...c, [rate.division]: { ...draft, minDays: e.target.value } }))} className={field} inputMode="numeric" /></label>
                <label className={labelClass}>Max days<input value={draft.maxDays} onChange={(e) => setRateDrafts((c) => ({ ...c, [rate.division]: { ...draft, maxDays: e.target.value } }))} className={field} inputMode="numeric" /></label>
                <div className="flex items-end gap-2">
                  <label className="flex items-center gap-1.5 text-[12px] font-semibold text-[#5e526d]">
                    <input type="checkbox" checked={draft.active} onChange={(e) => setRateDrafts((c) => ({ ...c, [rate.division]: { ...draft, active: e.target.checked } }))} /> Active
                  </label>
                  <button type="button" disabled={busy === `rate-${rate.division}`} onClick={() => void saveRate(rate.division)}
                    className="h-10 rounded-lg bg-brand-600 px-3 text-[12.5px] font-bold text-white disabled:opacity-50">
                    {busy === `rate-${rate.division}` ? "Saving…" : "Save"}
                  </button>
                </div>
              </div>
            );
          })}
          {!rates.length && <p className="text-sm text-[#7b6d8c]"><LoaderCircle size={14} className="animate-spin" /> Loading zone rates…</p>}
        </div>
      )}

      {(tab === "min" || tab === "product") && (
        <div className="mt-5">
          <div className="grid gap-3 rounded-xl border border-[#eee6f7] bg-[#fbf8fe] p-4 md:grid-cols-3">
            <label className={labelClass}>Rule name<input value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder={tab === "min" ? "Free delivery over ৳1,500" : "Shoes free delivery"} /></label>
            {tab === "min" ? (
              <label className={labelClass}>Minimum order (৳)<input value={threshold} onChange={(e) => setThreshold(e.target.value)} className={field} inputMode="decimal" placeholder="1500" /></label>
            ) : (
              <>
                <label className={labelClass}>Scope
                  <select value={scope} onChange={(e) => setScope(e.target.value as "WHOLE_SHIPMENT" | "ELIGIBLE_SHARE")} className={field}>
                    <option value="ELIGIBLE_SHARE">Eligible product share only</option>
                    <option value="WHOLE_SHIPMENT">Whole shipment free</option>
                  </select>
                </label>
                <label className={labelClass}>Minimum quantity<input value={minQuantity} onChange={(e) => setMinQuantity(e.target.value)} className={field} inputMode="numeric" /></label>
                <label className={labelClass}>Product IDs (comma separated)<input value={productIds} onChange={(e) => setProductIds(e.target.value)} className={field} /></label>
                <label className={labelClass}>Category IDs (comma separated)<input value={categoryIds} onChange={(e) => setCategoryIds(e.target.value)} className={field} /></label>
              </>
            )}
            <label className={labelClass}>Funding
              <select value={funding} onChange={(e) => setFunding(e.target.value as "PLATFORM" | "SELLER" | "SHARED")} className={field}>
                <option value="PLATFORM">ANAN pays</option>
                <option value="SELLER">Seller pays</option>
                <option value="SHARED">Shared</option>
              </select>
            </label>
            {funding === "SHARED" && <label className={labelClass}>Seller share %<input value={sellerShare} onChange={(e) => setSellerShare(e.target.value)} className={field} inputMode="numeric" /></label>}
            <label className={labelClass}>Max subsidy per shipment (৳, blank = fee)<input value={maxSubsidy} onChange={(e) => setMaxSubsidy(e.target.value)} className={field} inputMode="decimal" /></label>
            <label className={labelClass}>Divisions (comma separated, blank = all)<input value={divisions} onChange={(e) => setDivisions(e.target.value)} className={field} placeholder="Dhaka, Chattogram" /></label>
          </div>
          <button type="button" disabled={busy === "rule"} onClick={() => void createRule(tab === "min" ? "MIN_ORDER" : "PRODUCT")}
            className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50">
            <Plus size={15} /> {busy === "rule" ? "Creating…" : tab === "min" ? "Create minimum-order rule" : "Create product rule"}
          </button>

          <div className="mt-5 space-y-2">
            {(tab === "min" ? minRules : productRules).map((rule) => (
              <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#eee6f7] px-4 py-3">
                <div>
                  <p className="text-[13px] font-bold text-[#302344]">{rule.name} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${rule.isActive && (rule.status ?? "ACTIVE") === "ACTIVE" ? "bg-emerald-100 text-emerald-700" : (rule.status ?? "ACTIVE") === "PENDING_APPROVAL" ? "bg-amber-100 text-amber-800" : "bg-[#f6f0fb] text-[#7b6d8c]"}`}>{(rule.status ?? "ACTIVE") === "PENDING_APPROVAL" ? "Pending approval" : (rule.status ?? "ACTIVE") === "REJECTED" ? "Rejected" : rule.isActive ? "Active" : "Paused"}</span></p>
                  <p className="text-[11.5px] text-[#7b6d8c]">
                    {rule.kind === "MIN_ORDER" ? `Free over ${formatTaka(rule.thresholdPaisa ?? "0")}` : `${rule.scope === "WHOLE_SHIPMENT" ? "Whole shipment" : "Eligible share"} · qty ${rule.minQuantity}`}
                    {" · "}{rule.funding}{rule.funding === "SHARED" && rule.sellerSharePercent !== null ? ` (${rule.sellerSharePercent}% seller)` : ""}
                    {rule.maxSubsidyPaisa ? ` · max ${formatTaka(rule.maxSubsidyPaisa)}` : ""}
                    {rule.divisions.length ? ` · ${rule.divisions.join(", ")}` : ""}
                  </p>
                  <p className="text-[11px] text-[#9a8bab]">{rule.targets.map((t) => `${t.kind}:${t.targetId}`).join(" · ") || "All eligible lines"}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(rule.status ?? "ACTIVE") === "PENDING_APPROVAL" && (
                    <>
                      <button type="button" disabled={busy === rule.id} onClick={() => void setRuleStatus(rule, "ACTIVE")}
                        className="h-9 rounded-lg bg-emerald-600 px-3 text-[12px] font-bold text-white disabled:opacity-50">Approve</button>
                      <button type="button" disabled={busy === rule.id} onClick={() => void setRuleStatus(rule, "REJECTED")}
                        className="h-9 rounded-lg border border-rose-200 px-3 text-[12px] font-bold text-rose-700 disabled:opacity-50">Reject</button>
                    </>
                  )}
                  <button type="button" disabled={busy === rule.id} onClick={() => void toggleRule(rule)}
                    className="h-9 rounded-lg border border-[#e8e1f0] px-3 text-[12px] font-bold text-[#5e526d] disabled:opacity-50">
                    {busy === rule.id ? "Saving…" : rule.isActive ? "Pause" : "Activate"}
                  </button>
                </div>
              </div>
            ))}
            {(tab === "min" ? minRules : productRules).length === 0 && <p className="text-sm text-[#7b6d8c]">No rules yet. The zone “free above” amount in Zone rates still works on its own.</p>}
          </div>
          <p className="mt-3 text-[12px] text-[#7b6d8c]">Coupon free shipping lives in Pricing &amp; promotions: set a coupon’s shipping discount to 100% (for example ANAN_FREESHIP). When several offers match one shipment, checkout waives the fee once, by the highest benefit.</p>
        </div>
      )}

      {tab === "shipments" && (
        <div className="mt-5 overflow-x-auto">
          {busy === "shipments" && <p className="text-sm text-[#7b6d8c]"><LoaderCircle size={14} className="animate-spin" /> Loading shipments…</p>}
          <table className="w-full text-left text-[12px]">
            <thead><tr className="text-[#7b6d8c]"><th className="py-2 pr-3">Store</th><th className="pr-3">Courier</th><th className="pr-3">Tracking</th><th className="pr-3">Status</th><th className="pr-3">Mode</th><th className="pr-3">Base fee</th><th className="pr-3">Subsidy</th><th>Final fee</th></tr></thead>
            <tbody>
              {shipments.map((row, index) => (
                <tr key={index} className="border-t border-[#f3eef9]">
                  <td className="py-2 pr-3">{String(row.storeName ?? "")}</td>
                  <td className="pr-3">{String(row.courierName ?? row.provider ?? "")}</td>
                  <td className="pr-3">{String(row.trackingNumber ?? "")}</td>
                  <td className="pr-3">{String(row.status ?? "")}</td>
                  <td className="pr-3">{String(row.deliveryMode ?? "")}</td>
                  <td className="pr-3">{row.baseFeePaisa ? formatTaka(String(row.baseFeePaisa)) : "—"}</td>
                  <td className="pr-3">{row.subsidyPaisa ? formatTaka(String(row.subsidyPaisa)) : "—"}</td>
                  <td>{row.finalFeePaisa ? formatTaka(String(row.finalFeePaisa)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shipments.length && busy !== "shipments" && <p className="py-3 text-sm text-[#7b6d8c]">No courier shipments yet.</p>}
        </div>
      )}
    </section>
  );
}
