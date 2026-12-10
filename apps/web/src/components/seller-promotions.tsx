"use client";

import { useCallback, useEffect, useState } from "react";
import { formatTaka } from "@/lib/format";

type Coupon = {
  id: string;
  name: string;
  description: string | null;
  kind: "PERCENT" | "FIXED" | "FIXED_PRICE" | "BUY_X_GET_Y";
  value: number;
  buyQuantity: number | null;
  getQuantity: number | null;
  getDiscountPercent: number;
  shippingDiscountPercent: number;
  maxShippingDiscountPaisa?: string | null;
  applyDiscountTo: "ACTUAL" | "DISCOUNTED";
  eligibleEmails: string[];
  eligiblePhones: string[];
  combineWithProductDiscounts: boolean;
  combineWithOrderDiscounts: boolean;
  combineWithShippingDiscounts: boolean;
  firstOrderOnly: boolean;
  tags: string[];
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "EXPIRED";
  startsAt: string | null;
  endsAt: string | null;
  totalUsageLimit: number | null;
  perCustomerLimit: number | null;
  maxDiscountPaisa: string | null;
  minOrderPaisa: string;
  eligibility: { kind: string; targetId: string; mode: string }[];
  rules: { type: string; threshold: number; targets: string[] }[];
  codes: { id: string; code: string; isActive: boolean }[];
  usedCount: number;
  redemptionCount: number;
};

type Analytics = {
  coupons: { campaignId: string; name: string; discountPaisa: string; orders: number; redeemed: number; reserved: number; released: number }[];
  totals: { discountPaisa: string; orders: number; redemptions: number };
};

type ProductOption = { id: string; nameEn: string; categoryId: string; categoryName: string };

const emptyForm = {
  name: "",
  description: "",
  kind: "PERCENT" as Coupon["kind"],
  value: "10",
  buyQuantity: "2",
  getQuantity: "1",
  getDiscountPercent: "100",
  shippingDiscountPercent: "0",
  maxShippingDiscountPaisa: "",
  applyDiscountTo: "ACTUAL" as "ACTUAL" | "DISCOUNTED",
  minOrderTaka: "",
  minQuantity: "",
  minRequirement: "none" as "none" | "amount" | "quantity",
  maxDiscountTaka: "",
  totalUsageLimit: "",
  perCustomerLimit: "1",
  eligibleEmailsText: "",
  eligibleContactsText: "",
  includeShipping: false,
  combineWithProductDiscounts: true,
  combineWithOrderDiscounts: true,
  combineWithShippingDiscounts: true,
  firstOrderOnly: false,
  tags: [] as string[],
  tagsText: "",
  stackable: false,
  walletVisible: true,
  isActive: true,
  startsAt: "",
  endsAt: "",
  code: "",
  prefix: "ANAN_",
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    ...init,
    headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof payload.message === "string" ? payload.message : Array.isArray(payload.message) ? payload.message.join(", ") : "Request failed.",
    );
  }
  return payload;
}

const taka = (paisa: string | null) => (paisa === null ? "" : (Number(paisa) / 100).toString());
const paisa = (value: string) => Math.round(Number(value || "0") * 100);
const splitList = (value: string) => value.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);

function couponLabel(coupon: Coupon) {
  if (coupon.kind === "PERCENT") return `${coupon.value}% off`;
  if (coupon.kind === "BUY_X_GET_Y") return `Buy ${coupon.buyQuantity ?? "?"} Get ${coupon.getQuantity ?? "?"} (${coupon.getDiscountPercent}% off)`;
  if (coupon.kind === "FIXED_PRICE") return `Fixed ${formatTaka(coupon.value)}`;
  return `${formatTaka(coupon.value)} off`;
}

export function SellerPromotions() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [categories, setCategories] = useState<{ id: string; nameEn: string }[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [form, setForm] = useState({ ...emptyForm });
  const [tagDraft, setTagDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [couponData, analyticsData, productData] = await Promise.all([
        api("/api/seller/promotions"),
        api("/api/seller/promotions?view=analytics"),
        api("/api/seller/promotions?view=products"),
      ]);
      setCoupons(couponData.coupons ?? []);
      setAnalytics(analyticsData);
      setProducts(productData.products ?? []);
      setCategories(productData.categories ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your coupons.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function generateCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let body = "";
    for (let index = 0; index < 8; index += 1) body += alphabet[Math.floor(Math.random() * alphabet.length)];
    setForm((draft) => ({ ...draft, code: `${draft.prefix || ""}${body}`.toUpperCase() }));
  }

  function resetForm() {
    setForm({ ...emptyForm });
    setSelectedProducts([]);
    setSelectedCategories([]);
    setEditingId(null);
  }

  function edit(coupon: Coupon) {
    setEditingId(coupon.id);
    setForm({
      name: coupon.name,
      description: coupon.description ?? "",
      kind: coupon.kind,
      value: coupon.kind === "PERCENT" ? String(coupon.value) : taka(String(coupon.value)),
      buyQuantity: coupon.buyQuantity === null ? "2" : String(coupon.buyQuantity),
      getQuantity: coupon.getQuantity === null ? "1" : String(coupon.getQuantity),
      getDiscountPercent: String(coupon.getDiscountPercent),
      shippingDiscountPercent: String(coupon.shippingDiscountPercent),
      maxShippingDiscountPaisa: coupon.maxShippingDiscountPaisa ? String(Number(coupon.maxShippingDiscountPaisa) / 100) : "",
      applyDiscountTo: coupon.applyDiscountTo,
      minOrderTaka: taka(coupon.minOrderPaisa),
      minQuantity: String(coupon.rules.find((rule) => rule.type === "QUANTITY")?.threshold ?? ""),
      minRequirement: coupon.rules.some((rule) => rule.type === "QUANTITY") ? "quantity" : taka(coupon.minOrderPaisa) || coupon.rules.some((rule) => rule.type === "MIN_ORDER") ? "amount" : "none",
      maxDiscountTaka: taka(coupon.maxDiscountPaisa),
      totalUsageLimit: coupon.totalUsageLimit === null ? "" : String(coupon.totalUsageLimit),
      perCustomerLimit: coupon.perCustomerLimit === null ? "0" : String(coupon.perCustomerLimit),
      eligibleEmailsText: coupon.eligibleEmails.join(", "),
      eligibleContactsText: [...coupon.eligibleEmails, ...(coupon.eligiblePhones ?? [])].join(", "),
      includeShipping: coupon.shippingDiscountPercent > 0,
      combineWithProductDiscounts: coupon.combineWithProductDiscounts ?? true,
      combineWithOrderDiscounts: coupon.combineWithOrderDiscounts ?? true,
      combineWithShippingDiscounts: coupon.combineWithShippingDiscounts ?? true,
      tags: coupon.tags ?? [],
      firstOrderOnly: coupon.firstOrderOnly,
      tagsText: coupon.tags.join(", "),
      stackable: false,
      walletVisible: true,
      isActive: coupon.status === "ACTIVE",
      startsAt: coupon.startsAt ? coupon.startsAt.slice(0, 16) : "",
      endsAt: coupon.endsAt ? coupon.endsAt.slice(0, 16) : "",
      code: coupon.codes[0]?.code ?? "",
      prefix: "ANAN_",
    });
    setSelectedProducts(coupon.eligibility.filter((row) => row.kind === "PRODUCT").map((row) => row.targetId));
    setSelectedCategories(coupon.eligibility.filter((row) => row.kind === "CATEGORY").map((row) => row.targetId));
    setNotice("");
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = {
        name: form.name,
        description: form.description || undefined,
        kind: form.kind,
        value: form.kind === "BUY_X_GET_Y" ? 0 : form.kind === "PERCENT" ? Number(form.value) : paisa(form.value),
        buyQuantity: form.kind === "BUY_X_GET_Y" ? Number(form.buyQuantity || "0") : undefined,
        getQuantity: form.kind === "BUY_X_GET_Y" ? Number(form.getQuantity || "0") : undefined,
        getDiscountPercent: form.kind === "BUY_X_GET_Y" ? Number(form.getDiscountPercent || "100") : undefined,
        shippingDiscountPercent: form.includeShipping ? Number(form.shippingDiscountPercent || "0") : 0,
        maxShippingDiscountPaisa: form.maxShippingDiscountPaisa.trim() ? Math.round(Number(form.maxShippingDiscountPaisa) * 100) : null,
        applyDiscountTo: form.applyDiscountTo,
        minOrderPaisa: form.minRequirement === "amount" && form.minOrderTaka ? paisa(form.minOrderTaka) : 0,
        minQuantity: form.minRequirement === "quantity" && form.minQuantity ? Number(form.minQuantity) : 0,
        maxDiscountPaisa: form.maxDiscountTaka ? paisa(form.maxDiscountTaka) : undefined,
        totalUsageLimit: form.totalUsageLimit ? Number(form.totalUsageLimit) : 0,
        perCustomerLimit: form.perCustomerLimit === "0" ? 0 : form.perCustomerLimit ? Number(form.perCustomerLimit) : 1,
        eligibleEmails: form.eligibleContactsText ? form.eligibleContactsText.split(",").map((v) => v.trim()).filter((v) => v.includes("@")) : splitList(form.eligibleEmailsText),
        eligiblePhones: form.eligibleContactsText ? form.eligibleContactsText.split(",").map((v) => v.trim()).filter((v) => v && !v.includes("@")) : [],
        combineWithProductDiscounts: form.combineWithProductDiscounts,
        combineWithOrderDiscounts: form.combineWithOrderDiscounts,
        combineWithShippingDiscounts: form.combineWithShippingDiscounts,
        firstOrderOnly: form.firstOrderOnly,
        tags: form.tags.length ? form.tags : form.tagsText.split(",").map((value) => value.trim()).filter(Boolean),
        stackable: form.stackable,
        walletVisible: form.walletVisible,
        isActive: form.isActive,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
        categoryIds: selectedCategories,
        productIds: selectedProducts,
        ...(editingId ? {} : { code: form.code.trim() || undefined, prefix: form.code.trim() ? undefined : form.prefix.trim() || undefined }),
      };
      if (editingId) await api(`/api/seller/promotions/${editingId}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api("/api/seller/promotions", { method: "POST", body: JSON.stringify(body) });
      setNotice(editingId ? "Coupon updated." : "Coupon created. Your customers can use it now.");
      resetForm();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the coupon.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(coupon: Coupon) {
    setError("");
    try {
      await api(`/api/seller/promotions/${coupon.id}/status`, {
        method: "POST",
        body: JSON.stringify({ isActive: coupon.status !== "ACTIVE" }),
      });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change the coupon status.");
    }
  }

  async function deleteCoupon(coupon: Coupon) {
    const hint = coupon.redemptionCount > 0 ? "This coupon was used on a real order. The server will refuse the delete; pause it instead." : "This coupon has never been used on an order. It will be removed permanently, including its code. You cannot undo this.";
    if (!window.confirm(`Delete coupon \"${coupon.name}\" (${coupon.codes[0]?.code ?? "no code"})?\n\n${hint}`)) return;
    setError("");
    setNotice("");
    try {
      await api(`/api/seller/promotions/${coupon.id}`, { method: "DELETE" });
      if (editingId === coupon.id) resetForm();
      setNotice("Coupon deleted.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete the coupon.");
    }
  }

  const stats = new Map((analytics?.coupons ?? []).map((row) => [row.campaignId, row]));

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Seller Centre · Marketing</p>
        <h1 className="mt-1 text-[25px] font-extrabold tracking-[-.6px] text-[#282C3F]">Coupons</h1>
        <p className="mt-1 max-w-3xl text-[12.5px] leading-5 text-[#535766]">
          Create a coupon for your own store. It works only on your products, and ANAN recalculates the final discount at checkout.
        </p>
      </div>

      {error && <p className="rounded-[4px] bg-[#FFF0F4] px-3.5 py-2.5 text-[12px] font-bold text-[#d92c52]">{error}</p>}
      {notice && <p className="rounded-[4px] bg-[#E9F8F3] px-3.5 py-2.5 text-[12px] font-bold text-[#0b6b56]">{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-extrabold uppercase tracking-[.1em] text-[#94969F]">Discount given</p>
          <p className="mt-2 text-[22px] font-extrabold text-[#282C3F]">{formatTaka(analytics?.totals.discountPaisa ?? "0")}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-extrabold uppercase tracking-[.1em] text-[#94969F]">Orders</p>
          <p className="mt-2 text-[22px] font-extrabold text-[#282C3F]">{analytics?.totals.orders ?? 0}</p>
        </div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[10px] font-extrabold uppercase tracking-[.1em] text-[#94969F]">Uses</p>
          <p className="mt-2 text-[22px] font-extrabold text-[#282C3F]">{analytics?.totals.redemptions ?? 0}</p>
        </div>
      </div>

      <form onSubmit={submit} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-extrabold text-[#282C3F]">{editingId ? "Edit coupon" : "New coupon"}</h2>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-[11px] font-bold text-[#FF3F6C] underline">
              Cancel edit
            </button>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="block">
            <span className="field-label">Coupon name *</span>
            <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="field-input" required minLength={2} maxLength={120} placeholder="Summer Sale 25%" />
          </label>
          <div className="block">
            <span className="field-label">Coupon code</span>
            <div className="mt-1.5 flex gap-1.5">
              {!editingId && <span className="flex h-10 shrink-0 items-center rounded border border-[#D4D5D9] bg-[#F5F5F6] px-2 font-mono text-[12px] font-bold text-[#535766]">ANAN_</span>}
              <input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/^ANAN_/, "") })} className="h-10 min-w-0 flex-1 rounded border border-[#D4D5D9] px-2 font-mono text-[12px]" placeholder="SUMMER25" disabled={Boolean(editingId)} />
              {!editingId && (
                <button type="button" onClick={generateCode} className="h-10 shrink-0 rounded bg-[#EEF4FF] px-2.5 text-[11px] font-bold text-[#3155a6]">
                  Generate code
                </button>
              )}
            </div>
            {!editingId && (
              <span className="mt-1 block text-[10px] text-[#94969F]">ANAN_ is the system prefix — type only your part (e.g. SUMMER25) and the final code becomes ANAN_SUMMER25. Format: ANAN_[YOUR CODE]. Leave blank and press Generate for a random code.</span>
            )}
            {editingId && (
              <span className="mt-1 block text-[10px] text-[#94969F]">Existing code can't be changed. Deactivate and create a new coupon for a different code.</span>
            )}
          </div>
          <label className="block">
            <span className="field-label">Discount type</span>
            <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as Coupon["kind"] })} className="field-input">
              <option value="PERCENT">Percentage (%)</option>
              <option value="FIXED">Flat discount (৳)</option>
              <option value="FIXED_PRICE">Fixed price</option>
              <option value="BUY_X_GET_Y">Buy X Get Y</option>
            </select>
          </label>
          {form.kind !== "BUY_X_GET_Y" ? (
            <label className="block">
              <span className="field-label">{form.kind === "PERCENT" ? "Percent off" : form.kind === "FIXED_PRICE" ? "Final price (৳)" : "Amount off (৳)"}</span>
              <input type="number" min={1} value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} className="field-input" required />
            </label>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="field-label">Buy X</span>
                <input type="number" min={1} value={form.buyQuantity} onChange={(event) => setForm({ ...form, buyQuantity: event.target.value })} className="field-input" required />
              </label>
              <label className="block">
                <span className="field-label">Get Y</span>
                <input type="number" min={1} value={form.getQuantity} onChange={(event) => setForm({ ...form, getQuantity: event.target.value })} className="field-input" required />
              </label>
              <label className="block">
                <span className="field-label">Get % off</span>
                <input type="number" min={0} max={100} value={form.getDiscountPercent} onChange={(event) => setForm({ ...form, getDiscountPercent: event.target.value })} className="field-input" />
              </label>
            </div>
          )}
          <label className="block">
            <span className="field-label">Apply discount to</span>
            <select value={form.applyDiscountTo} onChange={(event) => setForm({ ...form, applyDiscountTo: event.target.value as "ACTUAL" | "DISCOUNTED" })} className="field-input">
              <option value="ACTUAL">Actual price</option>
              <option value="DISCOUNTED">Discounted price</option>
            </select>
          </label>
          <label className="block">
            <span className="field-label">Shipping discount %</span>
            <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#535766]">
              <input type="checkbox" checked={form.includeShipping} onChange={(event) => setForm({ ...form, includeShipping: event.target.checked })} className="accent-[#FF3F6C]" />
              Provide free shipping or a shipping discount with this coupon
            </label>
            <input type="number" min={0} max={100} disabled={!form.includeShipping} value={form.shippingDiscountPercent} onChange={(event) => setForm({ ...form, shippingDiscountPercent: event.target.value })} className="field-input" placeholder="100 = free delivery" />
            <input type="number" min={0} disabled={!form.includeShipping} placeholder="Max shipping discount (৳, blank = no cap)" value={form.maxShippingDiscountPaisa} onChange={(event) => setForm({ ...form, maxShippingDiscountPaisa: event.target.value })} className="field-input" />
          </label>
          <div className="block sm:col-span-2">
            <span className="field-label">Minimum purchase requirements</span>
            <div className="mt-1.5 space-y-1.5">
              <label className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                <input type="radio" name="seller-min-requirement" checked={form.minRequirement === "none"} onChange={() => setForm({ ...form, minRequirement: "none" })} className="accent-[#FF3F6C]" />
                No minimum requirements
              </label>
              <label className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                <input type="radio" name="seller-min-requirement" checked={form.minRequirement === "amount"} onChange={() => setForm({ ...form, minRequirement: "amount" })} className="accent-[#FF3F6C]" />
                Minimum purchase amount
              </label>
              {form.minRequirement === "amount" && (
                <input type="number" min={0} value={form.minOrderTaka} onChange={(event) => setForm({ ...form, minOrderTaka: event.target.value })} className="field-input max-w-[220px]" placeholder="Minimum amount (৳)" />
              )}
              <label className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                <input type="radio" name="seller-min-requirement" checked={form.minRequirement === "quantity"} onChange={() => setForm({ ...form, minRequirement: "quantity" })} className="accent-[#FF3F6C]" />
                Minimum quantity of items
              </label>
              {form.minRequirement === "quantity" && (
                <input type="number" min={0} value={form.minQuantity} onChange={(event) => setForm({ ...form, minQuantity: event.target.value })} className="field-input max-w-[220px]" placeholder="Minimum quantity" />
              )}
            </div>
            <span className="mt-1 block text-[10px] text-[#94969F]">Counted across the products this coupon applies to — not the whole cart.</span>
          </div>
          <label className="block">
            <span className="field-label">Maximum discount (৳)</span>
            <input type="number" min={0} value={form.maxDiscountTaka} onChange={(event) => setForm({ ...form, maxDiscountTaka: event.target.value })} className="field-input" placeholder="No cap" />
          </label>
          <label className="block">
            <span className="field-label">Total usage limit</span>
            <input type="number" min={0} value={form.totalUsageLimit} onChange={(event) => setForm({ ...form, totalUsageLimit: event.target.value })} className="field-input" placeholder="100000" />
            <span className="mt-1 block text-[10px] text-[#94969F]">Maximum number of times this coupon can be used (0 for unlimited).</span>
          </label>
          <label className="block">
            <span className="field-label">Per-user limit</span>
            <input type="number" min={0} value={form.perCustomerLimit} onChange={(event) => setForm({ ...form, perCustomerLimit: event.target.value })} className="field-input" placeholder="1" />
            <span className="mt-1 block text-[10px] text-[#94969F]">Maximum times each user can use this coupon (0 for unlimited).</span>
          </label>
          <label className="block">
            <span className="field-label">Start date</span>
            <input type="datetime-local" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} className="field-input" />
            <span className="mt-1 block text-[10px] text-[#94969F]">Leave empty to make the coupon redeemable right away.</span>
          </label>
          <label className="block">
            <span className="field-label">Expiration date</span>
            <input type="datetime-local" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} className="field-input" />
            <span className="mt-1 block text-[10px] text-[#94969F]">The date when this coupon will expire. Leave empty for no expiry.</span>
          </label>
          <label className="block sm:col-span-2">
            <span className="field-label">Description</span>
            <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="field-input" maxLength={500} />
          </label>
          <div className="block sm:col-span-2">
            <span className="field-label">Tags</span>
            <div className="mt-1 flex flex-wrap gap-1">
              {form.tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[10.5px] font-bold text-[#3155a6]">
                  {tag}
                  <button type="button" onClick={() => setForm({ ...form, tags: form.tags.filter((item) => item !== tag) })} className="text-[#d92c52]">×</button>
                </span>
              ))}
            </div>
            <input value={tagDraft} onChange={(event) => setTagDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && tagDraft.trim()) { event.preventDefault(); const next = tagDraft.trim(); if (!form.tags.includes(next)) setForm({ ...form, tags: [...form.tags, next] }); setTagDraft(""); } }} className="field-input mt-1" placeholder="Type a tag and press Enter" />
            <span className="mt-1 block text-[10px] text-[#94969F]">For organising and filtering coupons. Never affects pricing.</span>
          </div>
          <label className="block sm:col-span-2 xl:col-span-4">
            <span className="field-label">Limit to certain email addresses or phone numbers</span>
            <input value={form.eligibleContactsText} onChange={(event) => setForm({ ...form, eligibleContactsText: event.target.value })} className="field-input" placeholder="user1@example.com, +8801712345678, user2@example.com, +8801887654321" />
            <span className="mt-1 block text-[10px] text-[#94969F]">Comma-separated list of email addresses or phone numbers (with country code) that can use this coupon.</span>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {(
            [
              ["isActive", "Activate coupon"],
              ["stackable", "Stackable with product discounts"],
              ["walletVisible", "Show in customer coupon wallet"],
              ["firstOrderOnly", "First order only"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
              <input
                type="checkbox"
                checked={Boolean(form[key])}
                onChange={(event) => setForm({ ...form, [key]: event.target.checked })}
                className="accent-[#FF3F6C]"
              />
              {label}
            </label>
          ))}
        </div>


        <div className="mt-4 rounded-[4px] border border-[#EAEAEC] p-3">
          <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Combinations</p>
          <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">Choose which other discounts this coupon can apply alongside. Both sides must agree — a deal also has to allow coupons on top of it.</p>
          <div className="mt-2 space-y-2">
            {([
              ["combineWithProductDiscounts", "Product discounts", "Multiple can apply per order"],
              ["combineWithOrderDiscounts", "Order discounts", "Multiple can apply per order"],
              ["combineWithShippingDiscounts", "Shipping discounts", "Only one can apply per order (best value wins)"],
            ] as const).map(([key, label, note]) => (
              <label key={key} className="flex items-start gap-2 text-[11.5px] font-semibold text-[#535766]">
                <input type="checkbox" checked={Boolean(form[key])} onChange={(event) => setForm({ ...form, [key]: event.target.checked })} className="mt-0.5 accent-[#FF3F6C]" />
                <span>{label}<span className="block text-[10.5px] font-normal text-[#94969F]">{note}</span></span>
              </label>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-[4px] border border-[#EAEAEC] p-3">
            <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Limit to certain products</p>
            <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">Limit this coupon to only work with certain products. Select the products this coupon can be applied to. Leave empty for all your products.</p>
            <div className="mt-2 max-h-36 space-y-1 overflow-auto">
              {products.map((product) => (
                <label key={product.id} className="flex items-center gap-2 rounded bg-[#FAFAFB] px-2 py-1.5 text-[11.5px] text-[#535766]">
                  <input
                    type="checkbox"
                    checked={selectedProducts.includes(product.id)}
                    onChange={(event) =>
                      setSelectedProducts(event.target.checked ? [...selectedProducts, product.id] : selectedProducts.filter((id) => id !== product.id))
                    }
                    className="accent-[#FF3F6C]"
                  />
                  <span className="truncate">{product.nameEn} <span className="text-[#94969F]">· {product.categoryName}</span></span>
                </label>
              ))}
              {!products.length && <p className="text-[11px] text-[#94969F]">You have no products yet.</p>}
            </div>
          </div>
          <div className="rounded-[4px] border border-[#EAEAEC] p-3">
            <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Apply to categories</p>
            <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">Apply this coupon to every product under the selected categories. You can pick categories from different groups. Leave empty for all your categories.</p>
            <div className="mt-2 max-h-36 space-y-1 overflow-auto">
              {categories.map((category) => (
                <label key={category.id} className="flex items-center gap-2 rounded bg-[#FAFAFB] px-2 py-1.5 text-[11.5px] text-[#535766]">
                  <input
                    type="checkbox"
                    checked={selectedCategories.includes(category.id)}
                    onChange={(event) =>
                      setSelectedCategories(event.target.checked ? [...selectedCategories, category.id] : selectedCategories.filter((id) => id !== category.id))
                    }
                    className="accent-[#FF3F6C]"
                  />
                  <span className="truncate">{category.nameEn}</span>
                </label>
              ))}
              {!categories.length && <p className="text-[11px] text-[#94969F]">No categories yet.</p>}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy} className="h-10 rounded-[4px] bg-[#FF3F6C] px-5 text-[12px] font-extrabold text-white disabled:opacity-60">
            {busy ? "Saving…" : editingId ? "Save changes" : "Create coupon"}
          </button>
          <button type="button" onClick={resetForm} disabled={busy} className="h-10 rounded-[4px] border border-[#E4E5E9] px-5 text-[12px] font-bold text-[#535766]">
            Cancel
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
        <table className="w-full min-w-[900px] text-left text-[11.5px]">
          <thead className="bg-[#F5F5F6] text-[10px] uppercase tracking-[.08em] text-[#94969F]">
            <tr>
              <th className="px-3 py-2.5">Coupon</th>
              <th className="px-3 py-2.5">Code</th>
              <th className="px-3 py-2.5">Discount</th>
              <th className="px-3 py-2.5">Usage</th>
              <th className="px-3 py-2.5">Given</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F4]">
            {coupons.map((coupon) => (
              <tr key={coupon.id} className="align-top">
                <td className="px-3 py-2.5">
                  <p className="font-bold text-[#282C3F]">{coupon.name}</p>
                  <p className="text-[10.5px] text-[#94969F]">
                    {coupon.startsAt ? new Date(coupon.startsAt).toLocaleDateString() : "Now"} → {coupon.endsAt ? new Date(coupon.endsAt).toLocaleDateString() : "No expiry"}
                  </p>
                  {coupon.tags.length ? <p className="mt-0.5 text-[10px] text-[#94969F]">{coupon.tags.join(" · ")}</p> : null}
                </td>
                <td className="px-3 py-2.5 font-mono text-[11px] font-bold text-[#282C3F]">{coupon.codes[0]?.code ?? "—"}</td>
                <td className="px-3 py-2.5 text-[#535766]">
                  {couponLabel(coupon)}
                  {coupon.shippingDiscountPercent > 0 ? <span className="block text-[10px] text-[#94969F]">−{coupon.shippingDiscountPercent}% delivery</span> : null}
                </td>
                <td className="px-3 py-2.5 text-[#535766]">
                  {coupon.usedCount}{coupon.totalUsageLimit ? ` / ${coupon.totalUsageLimit}` : ""}
                  <span className="block text-[10px] text-[#94969F]">{coupon.redemptionCount} redemptions</span>
                </td>
                <td className="px-3 py-2.5 font-bold text-[#282C3F]">
                  {formatTaka(stats.get(coupon.id)?.discountPaisa ?? "0")}
                  <span className="block text-[10px] font-normal text-[#94969F]">{stats.get(coupon.id)?.orders ?? 0} orders</span>
                </td>
                <td className="px-3 py-2.5">
                  <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${coupon.status === "ACTIVE" ? "bg-[#E9F8F3] text-[#0b6b56]" : "bg-[#F5F5F6] text-[#535766]"}`}>
                    {coupon.status === "ACTIVE" ? "Active" : "Inactive"}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => edit(coupon)} className="rounded border border-[#E4E5E9] px-2 py-1 text-[10px] font-bold text-[#535766]">
                      Edit
                    </button>
                    <button type="button" onClick={() => void toggleStatus(coupon)} className="rounded border border-[#E4E5E9] px-2 py-1 text-[10px] font-bold text-[#FF3F6C]">
                      {coupon.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </button>
                    <button type="button" onClick={() => void deleteCoupon(coupon)} className="rounded border border-[#f3d2dc] px-2 py-1 text-[10px] font-bold text-[#c21e45]">
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!coupons.length && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-[11.5px] text-[#94969F]">
                  No coupons yet. Create your first coupon above.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
