"use client";

import { useCallback, useEffect, useState } from "react";
import { formatTaka } from "@/lib/format";
import { confirmAction } from "@/components/confirm-dialog";
import { CouponCategoryPicker, CouponProductPicker } from "@/components/coupon-pickers";
import { CalendarClock, Coins, Layers, Mail, Percent, SlidersHorizontal, Target, Ticket, Truck, Users } from "lucide-react";
import {
  CouponFormModal,
  CouponFormSection,
  CouponLivePreview,
  CouponRadioOption,
  CouponSwitch,
  couponDateNote,
  couponFieldInput,
  couponFieldLabel,
  couponFieldStackInput,
  couponHint,
  couponLimitNote,
  couponOfferText,
  couponScopeNote,
  couponShippingNote,
} from "@/components/coupon-form-ui";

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

type ProductOption = { id: string; nameEn: string; categoryId: string; productCode?: string; sku?: string | null; categoryName: string; categoryPath?: string; pricePaisa?: string };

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
  const [categories, setCategories] = useState<{ id: string; nameEn: string; parentId?: string | null; path?: string }[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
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
    setFormOpen(false);
    setProductSearch("");
    setCategorySearch("");
  }

  function openCreate() {
    resetForm();
    setFormOpen(true);
    setError("");
    setNotice("");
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
    setFormOpen(true);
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
    if (!(await confirmAction({ title: `Delete coupon “${coupon.name}”?`, message: `${coupon.codes[0]?.code ?? "No code"} — ${hint}`, confirmLabel: "Delete coupon", danger: true }))) return;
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Seller Centre · Marketing</p>
          <h1 className="mt-1 text-[25px] font-extrabold tracking-[-.6px] text-[#282C3F]">Coupons</h1>
          <p className="mt-1 max-w-3xl text-[12.5px] leading-5 text-[#535766]">
            Create a coupon for your own store. It works only on your products, and ANAN recalculates the final discount at checkout.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="h-10 rounded-[4px] bg-[#FF3F6C] px-4 text-[12px] font-extrabold text-white">
          + New coupon
        </button>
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

      {formOpen && (
        <CouponFormModal
          title={editingId ? "Edit coupon" : "New coupon"}
          eyebrow="Seller Centre · Marketing"
          onClose={resetForm}
          onSubmit={submit}
          submitLabel={editingId ? "Save changes" : "Create coupon"}
          busy={busy}
          cancelLabel="Cancel"
          preview={(
            <CouponLivePreview
              data={{
                name: form.name,
                finalCode: editingId ? form.code : form.code.trim() ? `ANAN_${form.code.trim().toUpperCase().replace(/^ANAN_/, "")}` : "",
                offer: couponOfferText(form),
                shippingNote: couponShippingNote(form),
                active: form.isActive,
                dateNote: couponDateNote(form),
                limitNote: couponLimitNote(form),
                scopeNote: couponScopeNote({ products: selectedProducts.length, categories: selectedCategories.length, sellerScoped: true, minRequirement: form.minRequirement, minOrderTaka: form.minOrderTaka, minQuantity: form.minQuantity }),
                isEditing: Boolean(editingId),
              }}
            />
          )}
        >
          <CouponFormSection icon={<Ticket size={16} aria-hidden />} title="Basics" description="Name this offer and give customers a code to type at checkout.">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={couponFieldLabel}>Coupon name *</span>
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={couponFieldInput} required minLength={2} maxLength={120} placeholder="Summer Sale 25%" />
              </label>
              <div className="block">
                <span className={couponFieldLabel}>Coupon code</span>
                <div className="mt-1.5 flex gap-1.5">
                  {!editingId && <span className="flex h-10 shrink-0 items-center rounded-[6px] border border-[#FFE1E9] bg-[#FFF0F4] px-2 font-mono text-[11px] font-extrabold text-[#E6325C]">ANAN_</span>}
                  <input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/^ANAN_/, "") })} className="h-10 min-w-0 flex-1 rounded-[6px] border border-[#D4D5D9] px-3 font-mono text-[12.5px] font-bold outline-none transition placeholder:font-normal placeholder:text-[#B6B8C2] focus:border-[#FF3F6C] focus:ring-4 focus:ring-[#FF3F6C]/10" placeholder="SUMMER25" disabled={Boolean(editingId)} />
                  {!editingId && (
                    <button type="button" onClick={generateCode} className="h-10 shrink-0 rounded-[6px] bg-[#282C3F] px-3 text-[11px] font-extrabold text-white transition hover:bg-[#3A3F55]">
                      Generate
                    </button>
                  )}
                </div>
                <span className={couponHint}>
                  {editingId ? "Existing code can't be changed. Deactivate and create a new coupon for a different code." : "ANAN_ is added for you. Type only your part, for example SUMMER25, and the final code becomes ANAN_SUMMER25. Leave blank and press Generate for a random code."}
                </span>
              </div>
              <label className="block sm:col-span-2">
                <span className={couponFieldLabel}>Description</span>
                <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className={couponFieldInput} maxLength={500} placeholder="Short line customers see in their wallet" />
              </label>
            </div>
          </CouponFormSection>

          <CouponFormSection icon={<Percent size={16} aria-hidden />} title="Discount" description="Choose how much the customer saves, and whether delivery is included.">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={couponFieldLabel}>Discount type</span>
                <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as Coupon["kind"] })} className={couponFieldInput}>
                  <option value="PERCENT">Percentage (%)</option>
                  <option value="FIXED">Flat discount (৳)</option>
                  <option value="FIXED_PRICE">Fixed price</option>
                  <option value="BUY_X_GET_Y">Buy X Get Y</option>
                </select>
              </label>
              {form.kind !== "BUY_X_GET_Y" ? (
                <label className="block">
                  <span className={couponFieldLabel}>{form.kind === "PERCENT" ? "Percent off" : form.kind === "FIXED_PRICE" ? "Final price (৳)" : "Amount off (৳)"}</span>
                  <input type="number" min={1} value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} className={couponFieldInput} required />
                </label>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <label className="block">
                    <span className={couponFieldLabel}>Buy X</span>
                    <input type="number" min={1} value={form.buyQuantity} onChange={(event) => setForm({ ...form, buyQuantity: event.target.value })} className={couponFieldInput} required />
                  </label>
                  <label className="block">
                    <span className={couponFieldLabel}>Get Y</span>
                    <input type="number" min={1} value={form.getQuantity} onChange={(event) => setForm({ ...form, getQuantity: event.target.value })} className={couponFieldInput} required />
                  </label>
                  <label className="block">
                    <span className={couponFieldLabel}>Get % off</span>
                    <input type="number" min={0} max={100} value={form.getDiscountPercent} onChange={(event) => setForm({ ...form, getDiscountPercent: event.target.value })} className={couponFieldInput} />
                  </label>
                </div>
              )}
              <label className="block">
                <span className={couponFieldLabel}>Apply discount to</span>
                <select value={form.applyDiscountTo} onChange={(event) => setForm({ ...form, applyDiscountTo: event.target.value as "ACTUAL" | "DISCOUNTED" })} className={couponFieldInput}>
                  <option value="ACTUAL">Actual price</option>
                  <option value="DISCOUNTED">Discounted price</option>
                </select>
              </label>
              <label className="block">
                <span className={couponFieldLabel}>Maximum discount (৳)</span>
                <input type="number" min={0} value={form.maxDiscountTaka} onChange={(event) => setForm({ ...form, maxDiscountTaka: event.target.value })} className={couponFieldInput} placeholder="No cap" />
                <span className={couponHint}>Leave blank for no cap.</span>
              </label>
            </div>
            <div className="mt-3 rounded-[8px] border border-[#EAEAEC] bg-white p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <Truck size={16} className="mt-0.5 shrink-0 text-[#E6325C]" aria-hidden />
                  <div>
                    <p className="text-[12px] font-bold text-[#282C3F]">Free shipping or a shipping discount</p>
                    <p className="text-[10.5px] leading-4 text-[#94969F]">Provide free shipping or a shipping discount with this coupon.</p>
                  </div>
                </div>
                <input type="checkbox" checked={form.includeShipping} onChange={(event) => setForm({ ...form, includeShipping: event.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF3F6C]" />
              </div>
              {form.includeShipping && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className={couponFieldLabel}>Shipping discount %</span>
                    <input type="number" min={0} max={100} value={form.shippingDiscountPercent} onChange={(event) => setForm({ ...form, shippingDiscountPercent: event.target.value })} className={couponFieldInput} placeholder="100 = free delivery" />
                  </label>
                  <label className="block">
                    <span className={couponFieldLabel}>Max shipping discount (৳)</span>
                    <input type="number" min={0} placeholder="Blank = no cap" value={form.maxShippingDiscountPaisa} onChange={(event) => setForm({ ...form, maxShippingDiscountPaisa: event.target.value })} className={couponFieldInput} />
                  </label>
                </div>
              )}
            </div>
          </CouponFormSection>

          <CouponFormSection icon={<Coins size={16} aria-hidden />} title="Minimum purchase" description="Counted across the products this coupon applies to, not the whole cart.">
            <div className="grid gap-2 sm:grid-cols-3">
              <CouponRadioOption name="seller-min-requirement" checked={form.minRequirement === "none"} onChange={() => setForm({ ...form, minRequirement: "none" })} label="No minimum" note="Works on any eligible order." />
              <CouponRadioOption name="seller-min-requirement" checked={form.minRequirement === "amount"} onChange={() => setForm({ ...form, minRequirement: "amount" })} label="Minimum amount" note="Customer must reach a set spend." />
              <CouponRadioOption name="seller-min-requirement" checked={form.minRequirement === "quantity"} onChange={() => setForm({ ...form, minRequirement: "quantity" })} label="Minimum quantity" note="Customer must buy a set number." />
            </div>
            {form.minRequirement === "amount" && (
              <label className="mt-3 block max-w-[260px]">
                <span className={couponFieldLabel}>Minimum amount (৳)</span>
                <input type="number" min={0} value={form.minOrderTaka} onChange={(event) => setForm({ ...form, minOrderTaka: event.target.value })} className={couponFieldInput} placeholder="0" />
              </label>
            )}
            {form.minRequirement === "quantity" && (
              <label className="mt-3 block max-w-[260px]">
                <span className={couponFieldLabel}>Minimum quantity</span>
                <input type="number" min={0} value={form.minQuantity} onChange={(event) => setForm({ ...form, minQuantity: event.target.value })} className={couponFieldInput} placeholder="0" />
              </label>
            )}
            <span className={couponHint}>Only one minimum applies at a time.</span>
          </CouponFormSection>

          <CouponFormSection icon={<CalendarClock size={16} aria-hidden />} title="Dates and usage limits" description="Control when this coupon works and how many times it can be used.">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={couponFieldLabel}>Start date</span>
                <input type="datetime-local" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} className={couponFieldInput} />
                <span className={couponHint}>Leave empty to make the coupon redeemable right away.</span>
              </label>
              <label className="block">
                <span className={couponFieldLabel}>Expiration date</span>
                <input type="datetime-local" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} className={couponFieldInput} />
                <span className={couponHint}>The date when this coupon will expire. Leave empty for no expiry.</span>
              </label>
              <label className="block">
                <span className={couponFieldLabel}>Total usage limit</span>
                <input type="number" min={0} value={form.totalUsageLimit} onChange={(event) => setForm({ ...form, totalUsageLimit: event.target.value })} className={couponFieldInput} placeholder="100000" />
                <span className={couponHint}>Maximum number of times this coupon can be used (0 for unlimited).</span>
              </label>
              <label className="block">
                <span className={couponFieldLabel}>Per-user limit</span>
                <input type="number" min={0} value={form.perCustomerLimit} onChange={(event) => setForm({ ...form, perCustomerLimit: event.target.value })} className={couponFieldInput} placeholder="1" />
                <span className={couponHint}>Maximum times each user can use this coupon (0 for unlimited).</span>
              </label>
            </div>
          </CouponFormSection>

          <CouponFormSection icon={<Target size={16} aria-hidden />} title="Who can use it" description="Leave these empty to let every customer use the coupon.">
            <label className="block">
              <span className={couponFieldLabel}>Limit to certain email addresses or phone numbers</span>
              <input value={form.eligibleContactsText} onChange={(event) => setForm({ ...form, eligibleContactsText: event.target.value })} className={couponFieldStackInput} placeholder="user1@example.com, +8801712345678" />
              <span className={couponHint}>Comma-separated list of email addresses or phone numbers (with country code) that can use this coupon.</span>
            </label>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <CouponProductPicker
                products={products}
                sellerScoped
                selectedIds={selectedProducts}
                onToggle={(id, checked) => setSelectedProducts(checked ? [...selectedProducts, id] : selectedProducts.filter((value) => value !== id))}
                onClear={() => setSelectedProducts([])}
              />
              <CouponCategoryPicker
                categories={categories}
                sellerScoped
                selectedIds={selectedCategories}
                onToggle={(id, checked) => setSelectedCategories(checked ? [...selectedCategories, id] : selectedCategories.filter((value) => value !== id))}
                onClear={() => setSelectedCategories([])}
              />
            </div>
            {(selectedProducts.length > 0 || selectedCategories.length > 0) && (
              <p className="mt-2 text-[11px] leading-4 text-[#94969F]">
                This coupon applies only to your selected products ({selectedProducts.length}) and categories ({selectedCategories.length}).
              </p>
            )}
          </CouponFormSection>

          <div className="grid gap-4 lg:grid-cols-2">
            <CouponFormSection icon={<Layers size={16} aria-hidden />} title="Combinations" description="Choose which other discounts this coupon can apply alongside. Both sides must agree.">
              <div className="space-y-3">
                {([
                  ["combineWithProductDiscounts", "Product discounts", "Multiple can apply per order"],
                  ["combineWithOrderDiscounts", "Order discounts", "Multiple can apply per order"],
                  ["combineWithShippingDiscounts", "Shipping discounts", "Only one can apply per order (best value wins)"],
                ] as const).map(([key, label, note]) => (
                  <div key={key} className="rounded-[8px] border border-[#EAEAEC] bg-white px-3 py-2.5">
                    <CouponSwitch checked={Boolean(form[key])} onChange={(value) => setForm({ ...form, [key]: value })} label={label} note={note} />
                  </div>
                ))}
              </div>
            </CouponFormSection>

            <CouponFormSection icon={<SlidersHorizontal size={16} aria-hidden />} title="Settings" description="Visibility and activation for this coupon.">
              <div className="space-y-3">
                {([
                  ["isActive", "Activate coupon", "Customers can use it right away after you save."],
                  ["walletVisible", "Show in customer coupon wallet", "Customers can find and copy it in their wallet."],
                  ["firstOrderOnly", "First order only", "Only first orders can use this coupon."],
                  ["stackable", "Stackable with product discounts", "Allow it with other product discounts."],
                ] as const).map(([key, label, note]) => (
                  <div key={key} className="rounded-[8px] border border-[#EAEAEC] bg-white px-3 py-2.5">
                    <CouponSwitch checked={Boolean(form[key])} onChange={(value) => setForm({ ...form, [key]: value })} label={label} note={note} />
                  </div>
                ))}
              </div>
              <div className="mt-4">
                <span className={couponFieldLabel}>Tags</span>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {form.tags.map((tag) => (
                    <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[10.5px] font-bold text-[#3155a6]">
                      {tag}
                      <button type="button" onClick={() => setForm({ ...form, tags: form.tags.filter((item) => item !== tag) })} className="text-[#d92c52]">×</button>
                    </span>
                  ))}
                </div>
                <input value={tagDraft} onChange={(event) => setTagDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && tagDraft.trim()) { event.preventDefault(); const next = tagDraft.trim(); if (!form.tags.includes(next)) setForm({ ...form, tags: [...form.tags, next] }); setTagDraft(""); } }} className={couponFieldStackInput} placeholder="Type a tag and press Enter" />
                <span className={couponHint}>For organising and filtering coupons. Never affects pricing.</span>
              </div>
            </CouponFormSection>
          </div>

          <div className="rounded-[10px] border border-[#EAEAEC] bg-[#FCFCFD] p-3.5">
            <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#535766]"><Users size={14} className="text-[#E6325C]" aria-hidden /> Preview note</p>
            <p className="mt-1 text-[11px] leading-4 text-[#94969F]">The final discount is recalculated at checkout. If another discount does not allow coupons on top, ANAN keeps the better value.</p>
          </div>
        </CouponFormModal>
      )}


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
