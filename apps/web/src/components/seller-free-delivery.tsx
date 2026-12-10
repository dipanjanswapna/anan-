"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, Plus } from "lucide-react";

type Rule = {
  id: string;
  name: string;
  scope: string;
  funding: string;
  sellerSharePercent: number | null;
  minQuantity: number;
  maxSubsidyPaisa: string | null;
  divisions: string[];
  isActive: boolean;
  status?: string;
  targets: { kind: string; targetId: string; mode: string }[];
};

const field = "mt-1 h-10 w-full rounded-lg border border-[#e8e1f0] bg-white px-3 text-[12.5px] text-[#302344] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";
const takaToPaisa = (value: string) => {
  const cleaned = value.replace(/[^0-9.]/g, "");
  if (!cleaned) return undefined;
  const taka = Number.parseFloat(cleaned);
  return Number.isFinite(taka) ? String(Math.round(taka * 100)) : undefined;
};

export function SellerFreeDelivery() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [productIds, setProductIds] = useState("");
  const [scope, setScope] = useState<"WHOLE_SHIPMENT" | "ELIGIBLE_SHARE">("ELIGIBLE_SHARE");
  const [funding, setFunding] = useState<"SELLER" | "SHARED">("SELLER");
  const [sellerShare, setSellerShare] = useState("50");
  const [minQuantity, setMinQuantity] = useState("1");
  const [maxSubsidy, setMaxSubsidy] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/seller/delivery/free-rules", { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load your free-delivery offers.");
    setRules((payload.rules ?? []) as Rule[]);
  }, []);

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load your free-delivery offers."));
  }, [load]);

  async function create() {
    setBusy("create"); setError(""); setNotice("");
    try {
      const targets = productIds.split(/[,\s]+/).map((v) => v.trim()).filter(Boolean)
        .map((targetId) => ({ kind: "PRODUCT", targetId, mode: "INCLUDE" }));
      const response = await fetch("/api/seller/delivery/free-rules", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name || "Free delivery on selected products",
          kind: "PRODUCT",
          scope,
          funding,
          sellerSharePercent: funding === "SHARED" ? Number(sellerShare) || 50 : undefined,
          minQuantity: Number(minQuantity) || 1,
          maxSubsidyPaisa: maxSubsidy.trim() ? takaToPaisa(maxSubsidy) : undefined,
          targets,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The offer was not created.");
      setNotice("Free-delivery offer created. The waived fee is recorded against your store.");
      setName(""); setProductIds(""); setMaxSubsidy("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The offer was not created.");
    } finally { setBusy(""); }
  }

  async function toggle(rule: Rule) {
    setBusy(rule.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/seller/delivery/free-rules/${rule.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The offer was not updated.");
      setNotice(rule.isActive ? "Offer paused." : "Offer activated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The offer was not updated.");
    } finally { setBusy(""); }
  }

  return (
    <section className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
      <h2 className="text-[13px] font-extrabold text-[#302344]">Product free delivery offers</h2>
      <p className="mt-1 text-[12px] leading-5 text-[#7b6d8c]">
        Offer free delivery on your own products. A new offer needs Admin approval before it prices at checkout. By default only that product’s share of the shipment fee is waived;
        choose whole-shipment only if you want the whole fee covered. The subsidy is recorded against your store.
      </p>
      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Offer name<input value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder="Free delivery on shoes" /></label>
        <label className={labelClass}>Your product IDs (comma separated)<input value={productIds} onChange={(e) => setProductIds(e.target.value)} className={field} /></label>
        <label className={labelClass}>Scope
          <select value={scope} onChange={(e) => setScope(e.target.value as "WHOLE_SHIPMENT" | "ELIGIBLE_SHARE")} className={field}>
            <option value="ELIGIBLE_SHARE">Eligible product share only</option>
            <option value="WHOLE_SHIPMENT">Whole shipment free</option>
          </select>
        </label>
        <label className={labelClass}>Funding
          <select value={funding} onChange={(e) => setFunding(e.target.value as "SELLER" | "SHARED")} className={field}>
            <option value="SELLER">Seller pays</option>
            <option value="SHARED">Shared with ANAN</option>
          </select>
        </label>
        {funding === "SHARED" && <label className={labelClass}>Seller share %<input value={sellerShare} onChange={(e) => setSellerShare(e.target.value)} className={field} inputMode="numeric" /></label>}
        <label className={labelClass}>Minimum quantity<input value={minQuantity} onChange={(e) => setMinQuantity(e.target.value)} className={field} inputMode="numeric" /></label>
        <label className={labelClass}>Max subsidy per shipment (৳)<input value={maxSubsidy} onChange={(e) => setMaxSubsidy(e.target.value)} className={field} inputMode="decimal" /></label>
      </div>
      <button type="button" disabled={busy === "create"} onClick={() => void create()}
        className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50">
        <Plus size={15} /> {busy === "create" ? "Creating…" : "Create offer"}
      </button>

      <div className="mt-5 space-y-2">
        {rules.map((rule) => (
          <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#eee6f7] px-4 py-3">
            <div>
              <p className="text-[13px] font-bold text-[#302344]">{rule.name} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${(rule.status ?? "ACTIVE") === "PENDING_APPROVAL" ? "bg-amber-100 text-amber-800" : (rule.status ?? "ACTIVE") === "REJECTED" ? "bg-rose-100 text-rose-700" : rule.isActive ? "bg-emerald-100 text-emerald-700" : "bg-[#f6f0fb] text-[#7b6d8c]"}`}>{(rule.status ?? "ACTIVE") === "PENDING_APPROVAL" ? "Pending approval" : (rule.status ?? "ACTIVE") === "REJECTED" ? "Rejected" : rule.isActive ? "Active" : "Paused"}</span></p>
              <p className="text-[11.5px] text-[#7b6d8c]">{rule.scope === "WHOLE_SHIPMENT" ? "Whole shipment" : "Eligible share"} · {rule.funding}{rule.funding === "SHARED" && rule.sellerSharePercent !== null ? ` (${rule.sellerSharePercent}% seller)` : ""} · qty {rule.minQuantity}</p>
              <p className="text-[11px] text-[#9a8bab]">{rule.targets.map((t) => t.targetId).join(", ") || "All your products"}</p>
            </div>
            <button type="button" disabled={busy === rule.id} onClick={() => void toggle(rule)}
              className="h-9 rounded-lg border border-[#e8e1f0] px-3 text-[12px] font-bold text-[#5e526d] disabled:opacity-50">
              {busy === rule.id ? "Saving…" : rule.isActive ? "Pause" : "Activate"}
            </button>
          </div>
        ))}
        {!rules.length && <p className="flex items-center gap-2 text-sm text-[#7b6d8c]"><LoaderCircle size={14} /> No offers yet.</p>}
      </div>
    </section>
  );
}
