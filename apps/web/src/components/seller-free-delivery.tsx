"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ImageIcon, Pause, Play, Plus, Search, Truck, X } from "lucide-react";
import { toast } from "@/components/toast";
import { FieldError, apiJson, errorsFromPayload, fieldClass, labelClass, taka, toPaisa, type FieldErrors } from "@/components/delivery-system-shared";

type PickedProduct = {
  id: string; nameEn: string; nameBn?: string | null; pricePaisa: string;
  status: string; stockOnHand?: number; imageUrl?: string | null;
};
type Rule = {
  id: string; name: string; scope: string; funding: string;
  sellerSharePercent: number | null; minQuantity: number;
  maxSubsidyPaisa: string | null; isActive: boolean; status?: string;
  products?: PickedProduct[];
  targets: { kind: string; targetId: string; mode: string }[];
};

const statusBadge = (rule: Rule) => {
  const status = rule.status ?? "ACTIVE";
  if (status === "PENDING_APPROVAL") return { label: "Pending Admin approval · অনুমোদনের অপেক্ষায়", cls: "bg-amber-100 text-amber-800" };
  if (status === "REJECTED") return { label: "Rejected by Admin", cls: "bg-rose-100 text-rose-700" };
  return rule.isActive
    ? { label: "Active · চালু", cls: "bg-emerald-100 text-emerald-700" }
    : { label: "Paused · বন্ধ আছে", cls: "bg-[#F5F5F6] text-[#535766]" };
};

/**
 * Put free delivery on a product: pick own products (search + image/name,
 * never typed IDs), choose scope/funding/min quantity/max cap, submit for
 * Admin approval, pause/resume. Approved active offers show the storefront
 * badge and waive at checkout with the funding split recorded.
 */
export function SellerFreeDelivery() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [busy, setBusy] = useState("");
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<PickedProduct[]>([]);
  const [picked, setPicked] = useState<PickedProduct[]>([]);
  const [scope, setScope] = useState<"WHOLE_SHIPMENT" | "ELIGIBLE_SHARE">("ELIGIBLE_SHARE");
  const [funding, setFunding] = useState<"SELLER" | "SHARED">("SELLER");
  const [sellerShare, setSellerShare] = useState("50");
  const [minQuantity, setMinQuantity] = useState("1");
  const [maxSubsidy, setMaxSubsidy] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});

  const load = useCallback(async () => {
    const { res, payload } = await apiJson("/api/seller/delivery/free-rules");
    if (res.ok) setRules(payload.rules ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const searchProducts = useCallback(async (term: string) => {
    const query = new URLSearchParams({ status: "APPROVED", limit: "24" });
    if (term.trim()) query.set("search", term.trim());
    const { res, payload } = await apiJson(`/api/seller/products?${query}`);
    if (!res.ok) { setResults([]); return; }
    setResults((payload.products ?? []).map((p: any) => ({
      id: p.id, nameEn: p.nameEn, nameBn: p.nameBn, pricePaisa: p.pricePaisa,
      status: p.status, stockOnHand: p.stockOnHand,
      imageUrl: (p.images ?? []).find((i: any) => i.url)?.url ?? null,
    })));
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void searchProducts(search), 300);
    return () => clearTimeout(timer);
  }, [search, searchProducts]);

  const togglePick = (product: PickedProduct) => {
    setPicked((cur) => cur.some((p) => p.id === product.id) ? cur.filter((p) => p.id !== product.id) : [...cur, product]);
    setErrors((e) => ({ ...e, products: "" }));
  };

  const create = async () => {
    const next: FieldErrors = {};
    if (!picked.length) next.products = "Pick at least one product below. / অন্তত একটি পণ্য বেছে নিন।";
    const qty = Number.parseInt(minQuantity, 10);
    if (!Number.isInteger(qty) || qty < 1) next.minQuantity = "Minimum quantity must be 1 or more.";
    if (funding === "SHARED") {
      const share = Number.parseInt(sellerShare, 10);
      if (!Number.isInteger(share) || share < 1 || share > 99) next.sellerSharePercent = "Your share must be between 1% and 99%.";
    }
    if (maxSubsidy.trim() && !(Number.parseFloat(maxSubsidy) > 0)) next.maxSubsidyPaisa = "Enter a cap in taka, or leave blank for no cap.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy("create");
    const { res, payload } = await apiJson("/api/seller/delivery/free-rules", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim() || `Free delivery — ${picked[0].nameEn}`,
        kind: "PRODUCT", scope, funding,
        sellerSharePercent: funding === "SHARED" ? Number.parseInt(sellerShare, 10) : undefined,
        minQuantity: qty,
        maxSubsidyPaisa: maxSubsidy.trim() ? toPaisa(maxSubsidy) : undefined,
        targets: picked.map((p) => ({ kind: "PRODUCT", targetId: p.id, mode: "INCLUDE" })),
      }),
    });
    setBusy("");
    if (!res.ok) { setErrors(errorsFromPayload(payload)); toast(payload.message ?? "The offer was not created.", "error"); return; }
    toast("Offer submitted — waiting for Admin approval");
    setName(""); setPicked([]); setMaxSubsidy("");
    await load();
  };

  const toggle = async (rule: Rule) => {
    setBusy(rule.id);
    const { res, payload } = await apiJson(`/api/seller/delivery/free-rules/${rule.id}`, {
      method: "PATCH", body: JSON.stringify({ isActive: !rule.isActive }),
    });
    setBusy("");
    if (!res.ok) { toast(payload.message ?? "The offer was not updated.", "error"); return; }
    toast(rule.isActive ? "Offer paused — badge and checkout waiver stop" : "Offer resumed");
    await load();
  };

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]">
        <Truck size={17} className="text-brand-600" /> Free delivery on a product · পণ্যে ফ্রি ডেলিভারি
      </h2>
      <p className="mt-1 text-[12px] leading-5 text-[#535766]">
        Pick your product, choose who funds the waived fee, submit. <b>Admin approval</b> is required before it prices —
        once approved and active, the product card and product page show a <b>“Free delivery”</b> badge and checkout shows the waived amount and who funds it.
        Pause anytime; pausing stops the badge and the waiver for new orders.
      </p>

      <h3 className="mt-4 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 1 · Pick your product(s) / পণ্য বেছে নিন</h3>
      <div className={`mt-2 flex h-10 items-center gap-2 rounded-lg border bg-white px-3 ${errors.products ? "border-rose-500" : "border-[#EAEAEC]"}`}>
        <Search size={15} className="text-[#5F636E]" aria-hidden />
        <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search your products"
          placeholder="Search your live products by name…" className="w-full bg-transparent text-[12.5px] outline-none" />
      </div>
      <FieldError message={errors.products} />
      {picked.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {picked.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-2 rounded-full border border-brand-300 bg-brand-50 py-1 pl-1 pr-2 text-[11.5px] font-bold text-brand-800">
              {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-6 w-6 rounded-full object-cover" /> : <span className="grid h-6 w-6 place-items-center rounded-full bg-white text-brand-400"><ImageIcon size={12} /></span>}
              {p.nameEn}
              <button type="button" aria-label={`Remove ${p.nameEn}`} onClick={() => togglePick(p)}><X size={13} /></button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2 grid max-h-72 gap-2 overflow-auto sm:grid-cols-2">
        {results.map((p) => {
          const selected = picked.some((x) => x.id === p.id);
          return (
            <button key={p.id} type="button" onClick={() => togglePick(p)} aria-pressed={selected}
              className={`flex items-center gap-3 rounded-[4px] border p-2.5 text-left transition ${selected ? "border-brand-600 bg-brand-50 ring-2 ring-brand-100" : "border-[#EAEAEC] hover:border-brand-300"}`}>
              {p.imageUrl
                ? <img src={p.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-[4px] object-cover" />
                : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[4px] bg-[#F5F5F6] text-brand-300"><ImageIcon size={18} /></span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-bold text-[#282C3F]">{p.nameEn}</span>
                {p.nameBn ? <span className="block truncate text-[11px] text-[#535766]">{p.nameBn}</span> : null}
                <span className="block text-[11.5px] font-semibold text-[#535766]">{taka(p.pricePaisa)}{p.stockOnHand !== undefined ? ` · ${p.stockOnHand} in stock` : ""}</span>
              </span>
              {selected ? <Check size={16} className="shrink-0 text-brand-700" /> : null}
            </button>
          );
        })}
        {!results.length ? <p className="py-4 text-[12px] text-[#535766]">No live products match. Only approved (live) products can carry free delivery.</p> : null}
      </div>

      <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 2 · Scope, funding and limits / শর্ত ঠিক করুন</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Offer name (optional)
          <input value={name} onChange={(e) => setName(e.target.value)} className={fieldClass()} placeholder="Free delivery on shoes" />
        </label>
        <label className={labelClass}>Scope / কতটুকু ফ্রি
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className={fieldClass()}>
            <option value="ELIGIBLE_SHARE">Eligible product share only (recommended)</option>
            <option value="WHOLE_SHIPMENT">Whole shipment free</option>
          </select>
          <span className="mt-1 block text-[11px] font-normal text-[#5F636E]">{scope === "ELIGIBLE_SHARE" ? "Only this product's share of the parcel fee is waived." : "The whole parcel fee is waived when this product is in the cart."}</span>
        </label>
        <label className={labelClass}>Who funds it / কে বহন করবে
          <select value={funding} onChange={(e) => setFunding(e.target.value as typeof funding)} className={fieldClass()}>
            <option value="SELLER">I fund it (deducted from my payable)</option>
            <option value="SHARED">Shared with ANAN (Admin approves the split)</option>
          </select>
        </label>
        {funding === "SHARED" ? (
          <label className={labelClass}>My share %
            <input value={sellerShare} onChange={(e) => setSellerShare(e.target.value)} inputMode="numeric"
              aria-invalid={Boolean(errors.sellerSharePercent)} className={fieldClass(Boolean(errors.sellerSharePercent))} />
            <FieldError message={errors.sellerSharePercent} />
          </label>
        ) : null}
        <label className={labelClass}>Minimum quantity / সর্বনিম্ন পরিমাণ
          <input value={minQuantity} onChange={(e) => setMinQuantity(e.target.value)} inputMode="numeric"
            aria-invalid={Boolean(errors.minQuantity)} className={fieldClass(Boolean(errors.minQuantity))} />
          <FieldError message={errors.minQuantity} />
        </label>
        <label className={labelClass}>Max subsidy per shipment (৳, optional cap)
          <input value={maxSubsidy} onChange={(e) => setMaxSubsidy(e.target.value)} inputMode="decimal"
            aria-invalid={Boolean(errors.maxSubsidyPaisa)} className={fieldClass(Boolean(errors.maxSubsidyPaisa))} placeholder="No cap" />
          <FieldError message={errors.maxSubsidyPaisa} />
        </label>
      </div>

      <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 3 · Submit for Admin approval / অনুমোদনের জন্য পাঠান</h3>
      <button type="button" disabled={busy === "create"} onClick={() => void create()}
        className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold uppercase tracking-wide text-white disabled:opacity-50">
        <Plus size={15} /> {busy === "create" ? "Submitting…" : "Submit free-delivery offer"}
      </button>

      <div className="mt-5 space-y-2">
        {rules.map((rule) => {
          const badge = statusBadge(rule);
          return (
            <article key={rule.id} className="rounded-[4px] border border-[#EAEAEC] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-extrabold text-[#282C3F]">
                    {rule.name}
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${badge.cls}`}>{badge.label}</span>
                  </p>
                  <p className="mt-1 text-[11.5px] text-[#535766]">
                    {rule.scope === "WHOLE_SHIPMENT" ? "Whole shipment free" : "Eligible share only"} ·{" "}
                    {rule.funding === "SHARED" ? `Shared — you fund ${rule.sellerSharePercent ?? 50}%` : "You fund it"} ·{" "}
                    min qty {rule.minQuantity}
                    {rule.maxSubsidyPaisa ? ` · cap ${taka(rule.maxSubsidyPaisa)}/shipment` : " · no cap"}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(rule.products ?? []).map((p) => (
                      <span key={p.id} className="inline-flex items-center gap-2 rounded-full bg-[#F5F5F6] py-1 pl-1 pr-2.5 text-[11px] font-bold text-[#282C3F]">
                        {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-6 w-6 rounded-full object-cover" /> : <span className="grid h-6 w-6 place-items-center rounded-full bg-white text-brand-300"><ImageIcon size={12} /></span>}
                        {p.nameEn} · {taka(p.pricePaisa)}
                      </span>
                    ))}
                  </div>
                </div>
                {(rule.status ?? "ACTIVE") === "ACTIVE" ? (
                  <button type="button" disabled={busy === rule.id} onClick={() => void toggle(rule)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase text-[#282C3F] disabled:opacity-50">
                    {rule.isActive ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
        {!rules.length ? <p className="text-[12px] text-[#535766]">No free-delivery offers yet.</p> : null}
      </div>
    </section>
  );
}
