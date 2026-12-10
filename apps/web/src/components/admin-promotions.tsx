"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime, formatTaka } from "@/lib/format";

type Campaign = {
  id: string;
  name: string;
  description: string | null;
  channel: "PHYSICAL" | "DIGITAL" | "ALL";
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
  paymentMethods: string[];
  firstOrderOnly: boolean;
  tags: string[];
  sellerProfileId: string | null;
  ownerType: "PLATFORM" | "SELLER";
  maxDiscountPaisa: string | null;
  minOrderPaisa: string;
  priority: number;
  stackable: boolean;
  autoApply: boolean;
  walletVisible: boolean;
  newCustomersOnly: boolean;
  loyaltyTiers: string[];
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "EXPIRED";
  startsAt: string | null;
  endsAt: string | null;
  totalUsageLimit: number | null;
  perCustomerLimit: number | null;
  discountBudgetPaisa: string | null;
  restoreOnRefund: boolean;
  terms: string | null;
  createdAt: string;
  eligibility: { id: string; kind: string; targetId: string; mode: string }[];
  rules: { id: string; type: string; threshold: number; targets: string[] }[];
  codeCount: number;
  redemptionCount: number;
  usedCount: number;
  discountPaisa: string;
  orders: number;
  codes: Code[];
};

type Code = { id: string; code: string; title: string | null; isActive: boolean; totalUsageLimit: number | null; perCustomerLimit: number | null; expiresAt: string | null; createdAt: string };

type Summary = {
  campaigns: Record<string, number>;
  codes: Record<string, number>;
  redemptions: Record<string, number>;
  discount: { orders: number; totalDiscountPaisa: string; thisMonthPaisa: string; thisMonthOrders: number };
  topCampaigns: { campaignId: string; name: string; discountPaisa: string; orders: number }[];
  abuse: { phone: string; accounts: number; redemptions: number; campaigns: string[] }[];
};

type Redemption = {
  id: string;
  status: string;
  channel: string;
  orderKey: string;
  discountPaisa: string;
  codeSnapshot: string | null;
  reservedAt: string;
  committedAt: string | null;
  releaseReason: string | null;
  campaign: { name: string };
  customer: { name: string | null; phone: string } | null;
  promoCode: { code: string } | null;
};

type AuditEntry = { id: string; action: string; campaignName: string | null; code: string | null; actorUserId: string | null; detail: unknown; createdAt: string };
type PlanOption = { planId: string; planName: string; productName: string; productId: string };
type PickerProduct = { id: string; nameEn: string; categoryId: string; categoryName: string; categoryPath: string; storeName: string };
type PickerCategory = { id: string; nameEn: string; parentId: string | null; path: string };

type Eligibility = { kind: string; targetId: string; mode: "INCLUDE" | "EXCLUDE" };
type Rule = { type: string; threshold: number; targets: string };

const CHANNELS = ["ALL", "PHYSICAL", "DIGITAL"] as const;
const KINDS = ["PERCENT", "FIXED", "FIXED_PRICE", "BUY_X_GET_Y"] as const;
const COUPON_PAYMENT_METHODS = ["COD", "SSLCOMMERZ", "BKASH", "NAGAD", "ROCKET", "UPAY"] as const;
const STATUSES = ["DRAFT", "ACTIVE", "PAUSED", "EXPIRED"] as const;
const TIERS = ["BRONZE", "SILVER", "GOLD", "PLATINUM"] as const;
const ELIGIBILITY_KINDS = ["PRODUCT", "CATEGORY", "PLAN", "SELLER", "PRODUCT_TYPE", "DIGITAL_TYPE"] as const;
const RULE_TYPES = ["MIN_ORDER", "QUANTITY", "BUNDLE"] as const;

async function api(path: string, init?: RequestInit) {
  const response = await fetch(`/api/admin/promotions/${path}`, {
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

const statusTone = (status: string) =>
  status === "ACTIVE"
    ? "bg-[#E9F8F3] text-[#0b6b56]"
    : status === "PAUSED"
      ? "bg-[#FFF7E8] text-[#8a5a00]"
      : status === "EXPIRED"
        ? "bg-[#F5F5F6] text-[#535766]"
        : "bg-[#EEF4FF] text-[#3155a6]";

const emptyForm = {
  name: "",
  description: "",
  channel: "ALL" as (typeof CHANNELS)[number],
  kind: "PERCENT" as (typeof KINDS)[number],
  value: "10",
  buyQuantity: "2",
  getQuantity: "1",
  getDiscountPercent: "100",
  shippingDiscountPercent: "0",
  maxShippingDiscountPaisa: "",
  applyDiscountTo: "ACTUAL" as "ACTUAL" | "DISCOUNTED",
    eligibleEmailsText: "",
  eligibleContactsText: "",
  includeShipping: false,
  combineWithProductDiscounts: true,
  combineWithOrderDiscounts: true,
  combineWithShippingDiscounts: true,
  tags: [] as string[],
  paymentMethods: [] as string[],
  firstOrderOnly: false,
  tagsText: "", 
  maxDiscountTaka: "",
  minOrderTaka: "",
  minQuantity: "",
  minRequirement: "none" as "none" | "amount" | "quantity",
  priority: "0",
  stackable: true,
  autoApply: false,
  walletVisible: true,
  newCustomersOnly: false,
  loyaltyTiers: [] as string[],
  status: "DRAFT" as (typeof STATUSES)[number],
  startsAt: "",
  endsAt: "",
  totalUsageLimit: "",
  perCustomerLimit: "1",
  discountBudgetTaka: "",
  restoreOnRefund: true,
  terms: "",
};

export function AdminPromotions() {
  const [tab, setTab] = useState<"campaigns" | "redemptions" | "audit">("campaigns");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [redemptionStatus, setRedemptionStatus] = useState("");
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [pickerProducts, setPickerProducts] = useState<PickerProduct[]>([]);
  const [pickerCategories, setPickerCategories] = useState<PickerCategory[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [catSearch, setCatSearch] = useState("");
  const [prodSearch, setProdSearch] = useState("");
  const [form, setForm] = useState({ ...emptyForm });
  const [eligibility, setEligibility] = useState<Eligibility[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openCodes, setOpenCodes] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState("");
  const [codeDraft, setCodeDraft] = useState({ code: "", prefix: "ANAN_", count: "5", totalUsageLimit: "", perCustomerLimit: "" });

  const generateCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let body = "";
    for (let index = 0; index < 8; index += 1) body += alphabet[Math.floor(Math.random() * alphabet.length)];
    setCodeDraft((draft) => ({ ...draft, code: body.toUpperCase() }));
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [summaryData, campaignData, planData, pickerData] = await Promise.all([
        api("summary"),
        api("campaigns"),
        api("picker").catch(() => ({ products: [], categories: [] })),
        fetch("/api/admin/digital/products?limit=48", { cache: "no-store" }).then((response) => (response.ok ? response.json() : { items: [] })),
      ]);
      setSummary(summaryData);
      setCampaigns(campaignData.campaigns ?? []);
      setPickerProducts(pickerData.products ?? []);
      setPickerCategories(pickerData.categories ?? []);
      setPlans(
        (planData.items ?? []).flatMap((product: { nameEn: string; id: string; plans: { id: string; name: string }[] }) =>
          (product.plans ?? []).map((plan: { id: string; name: string }) => ({
            planId: plan.id,
            planName: plan.name,
            productName: product.nameEn,
            productId: product.id,
          })),
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load promotions.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadRedemptions = useCallback(async (status: string) => {
    try {
      const query = status ? `?status=${status}` : "";
      const payload = await api(`redemptions${query}`);
      setRedemptions(payload.redemptions ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load redemptions.");
    }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const payload = await api("audit");
      setAudit(payload.entries ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the audit trail.");
    }
  }, []);

  useEffect(() => {
    if (tab === "redemptions") void loadRedemptions(redemptionStatus);
  }, [tab, redemptionStatus, loadRedemptions]);

  useEffect(() => {
    if (tab === "audit") void loadAudit();
  }, [tab, loadAudit]);

  function resetForm() {
    setForm({ ...emptyForm });
    setEligibility([]);
    setRules([]);
    setEditingId(null);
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
        channel: form.channel,
        kind: form.kind,
        value: form.kind === "BUY_X_GET_Y" ? 0 : form.kind === "PERCENT" ? Number(form.value) : paisa(form.value),
        buyQuantity: form.kind === "BUY_X_GET_Y" ? Number(form.buyQuantity || "0") : undefined,
        getQuantity: form.kind === "BUY_X_GET_Y" ? Number(form.getQuantity || "0") : undefined,
        getDiscountPercent: form.kind === "BUY_X_GET_Y" ? Number(form.getDiscountPercent || "100") : undefined,
        shippingDiscountPercent: form.includeShipping ? Number(form.shippingDiscountPercent || "0") : 0,
        maxShippingDiscountPaisa: form.maxShippingDiscountPaisa.trim() ? Math.round(Number(form.maxShippingDiscountPaisa) * 100) : null,
        applyDiscountTo: form.applyDiscountTo,
        eligibleEmails: form.eligibleContactsText ? form.eligibleContactsText.split(",").map((value) => value.trim()).filter((value) => value.includes("@")) : form.eligibleEmailsText.split(/[,\s]+/).map((value) => value.trim()).filter(Boolean),
        eligiblePhones: form.eligibleContactsText ? form.eligibleContactsText.split(",").map((value) => value.trim()).filter((value) => value && !value.includes("@")) : [],
        combineWithProductDiscounts: form.combineWithProductDiscounts,
        combineWithOrderDiscounts: form.combineWithOrderDiscounts,
        combineWithShippingDiscounts: form.combineWithShippingDiscounts,
        paymentMethods: form.paymentMethods,
        firstOrderOnly: form.firstOrderOnly,
        tags: form.tagsText.split(",").map((value) => value.trim()).filter(Boolean),
        maxDiscountPaisa: form.maxDiscountTaka ? paisa(form.maxDiscountTaka) : undefined,
        minOrderPaisa: form.minRequirement === "amount" && form.minOrderTaka ? paisa(form.minOrderTaka) : 0,
        minQuantity: form.minRequirement === "quantity" && form.minQuantity ? Number(form.minQuantity) : 0,
        priority: Number(form.priority || "0"),
        stackable: form.stackable,
        autoApply: form.autoApply,
        walletVisible: form.walletVisible,
        newCustomersOnly: form.newCustomersOnly,
        loyaltyTiers: form.loyaltyTiers,
        status: form.status,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
        totalUsageLimit: form.totalUsageLimit ? Number(form.totalUsageLimit) : undefined,
        perCustomerLimit: form.perCustomerLimit === "0" ? 0 : form.perCustomerLimit ? Number(form.perCustomerLimit) : 1,
        discountBudgetPaisa: form.discountBudgetTaka ? paisa(form.discountBudgetTaka) : undefined,
        restoreOnRefund: form.restoreOnRefund,
        terms: form.terms || undefined,
        eligibility: eligibility.filter((row) => row.targetId.trim()),
        rules: rules.filter((rule) => rule.type !== "MIN_ORDER" && rule.type !== "QUANTITY").map((rule) => ({
          type: rule.type,
          threshold: Number(rule.threshold || 0),
          targets: rule.targets
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean),
        })),
      };
      await api(editingId ? `campaigns/${editingId}` : "campaigns", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      setNotice(editingId ? "Campaign updated." : "Campaign created.");
      resetForm();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the campaign.");
    } finally {
      setBusy(false);
    }
  }

  function edit(campaign: Campaign) {
    setEditingId(campaign.id);
    setForm({
      name: campaign.name,
      description: campaign.description ?? "",
      channel: campaign.channel,
      kind: campaign.kind,
      value: campaign.kind === "PERCENT" ? String(campaign.value) : taka(String(campaign.value)),
      buyQuantity: campaign.buyQuantity === null ? "2" : String(campaign.buyQuantity),
      getQuantity: campaign.getQuantity === null ? "1" : String(campaign.getQuantity),
      getDiscountPercent: String(campaign.getDiscountPercent),
      shippingDiscountPercent: String(campaign.shippingDiscountPercent),
      maxShippingDiscountPaisa: campaign.maxShippingDiscountPaisa ? String(Number(campaign.maxShippingDiscountPaisa) / 100) : "",
      applyDiscountTo: campaign.applyDiscountTo,
      eligibleEmailsText: campaign.eligibleEmails.join(", "),
      eligibleContactsText: [...campaign.eligibleEmails, ...(campaign.eligiblePhones ?? [])].join(", "),
      includeShipping: campaign.shippingDiscountPercent > 0,
      combineWithProductDiscounts: campaign.combineWithProductDiscounts ?? true,
      combineWithOrderDiscounts: campaign.combineWithOrderDiscounts ?? true,
      combineWithShippingDiscounts: campaign.combineWithShippingDiscounts ?? true,
      tags: campaign.tags ?? [],
      paymentMethods: campaign.paymentMethods,
      firstOrderOnly: campaign.firstOrderOnly,
      tagsText: campaign.tags.join(", "),
      maxDiscountTaka: taka(campaign.maxDiscountPaisa),
      minOrderTaka: taka(campaign.minOrderPaisa) || taka(String(campaign.rules.find((rule) => rule.type === "MIN_ORDER")?.threshold ?? "")),
      minQuantity: String(campaign.rules.find((rule) => rule.type === "QUANTITY")?.threshold ?? ""),
      minRequirement: campaign.rules.some((rule) => rule.type === "QUANTITY") ? "quantity" : taka(campaign.minOrderPaisa) || campaign.rules.some((rule) => rule.type === "MIN_ORDER") ? "amount" : "none",
      priority: String(campaign.priority),
      stackable: campaign.stackable,
      autoApply: campaign.autoApply,
      walletVisible: campaign.walletVisible,
      newCustomersOnly: campaign.newCustomersOnly,
      loyaltyTiers: campaign.loyaltyTiers,
      status: campaign.status,
      startsAt: campaign.startsAt ? campaign.startsAt.slice(0, 16) : "",
      endsAt: campaign.endsAt ? campaign.endsAt.slice(0, 16) : "",
      totalUsageLimit: campaign.totalUsageLimit === null ? "" : String(campaign.totalUsageLimit),
      perCustomerLimit: campaign.perCustomerLimit === null ? "0" : String(campaign.perCustomerLimit),
      discountBudgetTaka: taka(campaign.discountBudgetPaisa),
      restoreOnRefund: campaign.restoreOnRefund,
      terms: campaign.terms ?? "",
    });
    setEligibility(campaign.eligibility.map((row) => ({ kind: row.kind, targetId: row.targetId, mode: row.mode as "INCLUDE" | "EXCLUDE" })));
    setRules(campaign.rules.map((rule) => ({ type: rule.type, threshold: rule.threshold, targets: rule.targets.join(",") })));
    setNotice("");
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function setStatus(campaign: Campaign, status: string) {
    setError("");
    try {
      await api(`campaigns/${campaign.id}/status`, { method: "POST", body: JSON.stringify({ status }) });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change the status.");
    }
  }

  async function generateCodes(campaign: Campaign) {
    setError("");
    try {
      await api(`campaigns/${campaign.id}/codes`, {
        method: "POST",
        body: JSON.stringify({
          ...(codeDraft.code.trim() ? { code: codeDraft.code.trim() } : { count: Number(codeDraft.count || "5") }),
          ...(codeDraft.prefix.trim() ? { prefix: codeDraft.prefix.trim() } : {}),
          ...(codeDraft.totalUsageLimit ? { totalUsageLimit: Number(codeDraft.totalUsageLimit) } : {}),
          ...(codeDraft.perCustomerLimit ? { perCustomerLimit: Number(codeDraft.perCustomerLimit) } : {}),
        }),
      });
      setCodeDraft({ code: "", prefix: "ANAN_", count: "5", totalUsageLimit: "", perCustomerLimit: "" });
      setNotice("Promo codes generated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to generate codes.");
    }
  }

  async function deleteCampaign(campaign: Campaign) {
    const hint = campaign.redemptionCount > 0 ? "This coupon was used on a real order. The server will refuse the delete; pause it instead." : "This coupon has never been used on an order. It will be removed permanently, including its codes. You cannot undo this.";
    if (!window.confirm(`Delete coupon \"${campaign.name}\"?\n\n${hint}`)) return;
    setError("");
    setNotice("");
    try {
      await api(`campaigns/${campaign.id}`, { method: "DELETE" });
      if (editingId === campaign.id) resetForm();
      setNotice("Coupon deleted.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to delete the coupon.");
    }
  }

  async function revokeCode(id: string) {
    setError("");
    try {
      await api(`codes/${id}/revoke`, { method: "POST" });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to revoke the code.");
    }
  }

  const active = campaigns.filter((row) => row.status === "ACTIVE").length;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Pricing & promotions</p>
        <h1 className="mt-1 text-[25px] font-extrabold tracking-[-.6px] text-[#282C3F]">Campaign center</h1>
        <p className="mt-1 max-w-3xl text-[12.5px] leading-5 text-[#535766]">
          One engine prices every discount — physical products, AI subscriptions, top-ups, gift cards and downloads. Amounts are
          always recalculated on the server; nothing here is trusted from a browser.
        </p>
      </div>

      {error && <p className="rounded-[4px] bg-[#FFF0F4] px-3.5 py-2.5 text-[12px] font-bold text-[#d92c52]">{error}</p>}
      {notice && <p className="rounded-[4px] bg-[#E9F8F3] px-3.5 py-2.5 text-[12px] font-bold text-[#0b6b56]">{notice}</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Active campaigns", value: String(summary?.campaigns.active ?? active), note: `${summary?.campaigns.total ?? campaigns.length} total` },
          { label: "Promo codes", value: `${summary?.codes.active ?? 0}`, note: `${summary?.codes.total ?? 0} issued` },
          { label: "Discount given", value: formatTaka(summary?.discount.totalDiscountPaisa ?? "0"), note: `${summary?.discount.orders ?? 0} discounted orders` },
          { label: "This month", value: formatTaka(summary?.discount.thisMonthPaisa ?? "0"), note: `${summary?.discount.thisMonthOrders ?? 0} orders` },
        ].map((card) => (
          <div key={card.label} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[.1em] text-[#94969F]">{card.label}</p>
            <p className="mt-2 text-[22px] font-extrabold text-[#282C3F]">{card.value}</p>
            <p className="mt-0.5 text-[10.5px] text-[#94969F]">{card.note}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-1 border-b border-[#EAEAEC]">
        {(
          [
            ["campaigns", "Campaigns"],
            ["redemptions", "Redemptions"],
            ["audit", "Audit trail"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3.5 py-2.5 text-[11.5px] font-extrabold ${tab === key ? "border-[#FF3F6C] text-[#282C3F]" : "border-transparent text-[#94969F]"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "campaigns" && (
        <div className="space-y-5">
          <form onSubmit={submit} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-extrabold text-[#282C3F]">{editingId ? "Edit campaign" : "New campaign"}</h2>
              {editingId && (
                <button type="button" onClick={resetForm} className="text-[11px] font-bold text-[#FF3F6C] underline">
                  Cancel edit
                </button>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="block">
                <span className="field-label">Campaign name *</span>
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="field-input" required minLength={2} maxLength={120} />
              </label>
              <label className="block">
                <span className="field-label">Channel</span>
                <select value={form.channel} onChange={(event) => setForm({ ...form, channel: event.target.value as typeof form.channel })} className="field-input">
                  {CHANNELS.map((value) => (
                    <option key={value} value={value}>
                      {value === "ALL" ? "Physical + digital" : value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Discount type</span>
                <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as typeof form.kind })} className="field-input">
                  {KINDS.map((value) => (
                    <option key={value} value={value}>
                      {value === "PERCENT" ? "Percentage (%)" : value === "FIXED" ? "Flat discount (৳)" : value === "FIXED_PRICE" ? "Fixed price" : "Buy X Get Y"}
                    </option>
                  ))}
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
                <input type="number" min={0} max={100} value={form.shippingDiscountPercent} onChange={(event) => setForm({ ...form, shippingDiscountPercent: event.target.value })} className="field-input" placeholder="0" />
              </label>
              <label className="block">
                <span className="field-label">Maximum shipping discount (৳, blank = no cap)</span>
                <input type="number" min={0} value={form.maxShippingDiscountPaisa} onChange={(event) => setForm({ ...form, maxShippingDiscountPaisa: event.target.value })} className="field-input" placeholder="120" />
              </label>
              <label className="block">
                <span className="field-label">Maximum discount (৳)</span>
                <input type="number" min={0} value={form.maxDiscountTaka} onChange={(event) => setForm({ ...form, maxDiscountTaka: event.target.value })} className="field-input" placeholder="No cap" />
              </label>
              <div className="block sm:col-span-2">
                <span className="field-label">Minimum purchase requirements</span>
                <div className="mt-1.5 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                    <input type="radio" name="admin-min-requirement" checked={form.minRequirement === "none"} onChange={() => setForm({ ...form, minRequirement: "none" })} className="accent-[#FF3F6C]" />
                    No minimum requirements
                  </label>
                  <label className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                    <input type="radio" name="admin-min-requirement" checked={form.minRequirement === "amount"} onChange={() => setForm({ ...form, minRequirement: "amount" })} className="accent-[#FF3F6C]" />
                    Minimum purchase amount
                  </label>
                  {form.minRequirement === "amount" && (
                    <input type="number" min={0} value={form.minOrderTaka} onChange={(event) => setForm({ ...form, minOrderTaka: event.target.value })} className="field-input max-w-[220px]" placeholder="Minimum amount (৳)" />
                  )}
                  <label className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                    <input type="radio" name="admin-min-requirement" checked={form.minRequirement === "quantity"} onChange={() => setForm({ ...form, minRequirement: "quantity" })} className="accent-[#FF3F6C]" />
                    Minimum quantity of items
                  </label>
                  {form.minRequirement === "quantity" && (
                    <input type="number" min={0} value={form.minQuantity} onChange={(event) => setForm({ ...form, minQuantity: event.target.value })} className="field-input max-w-[220px]" placeholder="Minimum quantity" />
                  )}
                </div>
                <span className="mt-1 block text-[10px] text-[#94969F]">Counted across the products this coupon applies to — not the whole cart.</span>
              </div>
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
                <span className="field-label">Discount budget (৳)</span>
                <input type="number" min={0} value={form.discountBudgetTaka} onChange={(event) => setForm({ ...form, discountBudgetTaka: event.target.value })} className="field-input" placeholder="No budget cap" />
              </label>
              <label className="block">
                <span className="field-label">Start date</span>
                <input type="datetime-local" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} className="field-input" />
                <span className="mt-1 block text-[10px] text-[#94969F]">Leave empty to make the coupon redeemable right away.</span>
              </label>
              <label className="block">
                <span className="field-label">Expiration date</span>
                <input type="datetime-local" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} className="field-input" />
                <span className="mt-1 block text-[10px] text-[#94969F]">The date when this coupon will expire.</span>
              </label>
              <label className="block">
                <span className="field-label">Status</span>
                <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as typeof form.status })} className="field-input">
                  {STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Priority</span>
                <input type="number" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} className="field-input" />
              </label>
              <label className="block sm:col-span-2 xl:col-span-4">
                <span className="field-label">Description</span>
                <input value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="field-input" maxLength={500} />
              </label>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
<div className="block">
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
              <label className="block">
                <span className="field-label">Legacy email list (optional)</span>
                <input value={form.eligibleEmailsText} onChange={(event) => setForm({ ...form, eligibleEmailsText: event.target.value })} className="field-input" placeholder="Leave blank; use Restrictions below" />
              </label>
              <div>
                <span className="field-label">Allow payment methods (empty = all)</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {COUPON_PAYMENT_METHODS.map((method) => (
                    <label key={method} className="flex items-center gap-1 text-[10.5px] font-semibold text-[#535766]">
                      <input
                        type="checkbox"
                        checked={form.paymentMethods.includes(method)}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            paymentMethods: event.target.checked ? [...form.paymentMethods, method] : form.paymentMethods.filter((value) => value !== method),
                          })
                        }
                        className="accent-[#FF3F6C]"
                      />
                      {method}
                    </label>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="field-label">Combines with</span>
                <span className="mt-1 block text-[11px] leading-5 text-[#94969F]">Use the checkboxes below: product discounts, order discounts and shipping discounts stack only when every side allows it (stackable).</span>
              </label>
            </div>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              {[
                ["stackable", "Stackable with other discounts"],
                ["autoApply", "Apply automatically (no code)"],
                ["walletVisible", "Show collectible code in customer wallet"],
                ["newCustomersOnly", "First order only"],
                ["firstOrderOnly", "First order only (coupon rule)"],
                ["restoreOnRefund", "Restore usage after a refund"],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#535766]">
                  <input
                    type="checkbox"
                    checked={Boolean(form[key as keyof typeof form])}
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
                {[
                  ["combineWithProductDiscounts", "Product discounts", "Multiple can apply per order"],
                  ["combineWithOrderDiscounts", "Order discounts", "Multiple can apply per order"],
                  ["combineWithShippingDiscounts", "Shipping discounts", "Only one can apply per order (best value wins)"],
                ].map(([key, label, note]) => (
                  <label key={key} className="flex items-start gap-2 text-[11.5px] font-semibold text-[#535766]">
                    <input type="checkbox" checked={Boolean(form[key as keyof typeof form])} onChange={(event) => setForm({ ...form, [key]: event.target.checked })} className="mt-0.5 accent-[#FF3F6C]" />
                    <span>{label}<span className="block text-[10.5px] font-normal text-[#94969F]">{note}</span></span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-4 rounded-[4px] border border-[#EAEAEC] p-3">
              <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Restrictions</p>
              <label className="mt-2 flex items-center gap-2 text-[11.5px] font-semibold text-[#535766]">
                <input type="checkbox" checked={form.includeShipping} onChange={(event) => setForm({ ...form, includeShipping: event.target.checked })} className="accent-[#FF3F6C]" />
                Provide free shipping or a shipping discount with this coupon
              </label>
              {form.includeShipping && (
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="field-label">Shipping discount %</span><input type="number" min={0} max={100} value={form.shippingDiscountPercent} onChange={(event) => setForm({ ...form, shippingDiscountPercent: event.target.value })} className="field-input" placeholder="100 = free shipping" /></label>
                  <label className="block"><span className="field-label">Maximum shipping discount (৳, blank = no cap)</span><input type="number" min={0} value={form.maxShippingDiscountPaisa} onChange={(event) => setForm({ ...form, maxShippingDiscountPaisa: event.target.value })} className="field-input" placeholder="120" /></label>
                </div>
              )}
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <div>
                  <p className="text-[11px] font-bold text-[#535766]">Apply to categories</p>
                  <p className="mt-0.5 text-[10.5px] text-[#94969F]">Apply this coupon to every product under the selected categories. You can pick categories from different groups.</p>
                  <input value={catSearch} onChange={(event) => setCatSearch(event.target.value)} className="field-input mt-1" placeholder="Search categories…" />
                  <div className="mt-1 max-h-36 space-y-1 overflow-auto">
                    {pickerCategories.filter((cat) => !catSearch.trim() || cat.path.toLowerCase().includes(catSearch.trim().toLowerCase())).map((cat) => {
                      const checked = eligibility.some((row) => row.kind === "CATEGORY" && row.targetId === cat.id && row.mode === "INCLUDE");
                      return (
                        <label key={cat.id} className="flex items-center gap-2 rounded bg-[#FAFAFB] px-2 py-1.5 text-[11.5px] text-[#535766]">
                          <input type="checkbox" checked={checked} onChange={(event) => setEligibility(event.target.checked ? [...eligibility.filter((row) => !(row.kind === "CATEGORY" && row.targetId === cat.id)), { kind: "CATEGORY", targetId: cat.id, mode: "INCLUDE" as const }] : eligibility.filter((row) => !(row.kind === "CATEGORY" && row.targetId === cat.id)))} className="accent-[#FF3F6C]" />
                          <span className="truncate">{cat.path}</span>
                        </label>
                      );
                    })}
                    {!pickerCategories.length && <p className="text-[11px] text-[#94969F]">No categories loaded.</p>}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-bold text-[#535766]">Limit to certain products</p>
                  <p className="mt-0.5 text-[10.5px] text-[#94969F]">Limit this coupon to only work with certain products. Select the products this coupon can be applied to.</p>
                  <input value={prodSearch} onChange={(event) => setProdSearch(event.target.value)} className="field-input mt-1" placeholder="Search products…" />
                  <div className="mt-1 max-h-36 space-y-1 overflow-auto">
                    {pickerProducts.filter((prod) => !prodSearch.trim() || prod.nameEn.toLowerCase().includes(prodSearch.trim().toLowerCase()) || prod.categoryPath.toLowerCase().includes(prodSearch.trim().toLowerCase())).map((prod) => {
                      const checked = eligibility.some((row) => row.kind === "PRODUCT" && row.targetId === prod.id && row.mode === "INCLUDE");
                      return (
                        <label key={prod.id} className="flex items-center gap-2 rounded bg-[#FAFAFB] px-2 py-1.5 text-[11.5px] text-[#535766]">
                          <input type="checkbox" checked={checked} onChange={(event) => setEligibility(event.target.checked ? [...eligibility.filter((row) => !(row.kind === "PRODUCT" && row.targetId === prod.id)), { kind: "PRODUCT", targetId: prod.id, mode: "INCLUDE" as const }] : eligibility.filter((row) => !(row.kind === "PRODUCT" && row.targetId === prod.id)))} className="accent-[#FF3F6C]" />
                          <span className="truncate">{prod.nameEn} <span className="text-[#94969F]">· {prod.categoryPath} · {prod.storeName}</span></span>
                        </label>
                      );
                    })}
                    {!pickerProducts.length && <p className="text-[11px] text-[#94969F]">No approved products loaded.</p>}
                  </div>
                </div>
              </div>
              <label className="mt-3 block">
                <span className="field-label">Limit to certain email addresses or phone numbers</span>
                <input value={form.eligibleContactsText} onChange={(event) => setForm({ ...form, eligibleContactsText: event.target.value })} className="field-input" placeholder="user1@example.com, +8801712345678, user2@example.com, +8801887654321" />
                <span className="mt-1 block text-[10px] text-[#94969F]">Comma-separated list of email addresses or phone numbers (with country code) that can use this coupon.</span>
              </label>
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-[4px] border border-[#EAEAEC] p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Eligibility</p>
                  <button type="button" onClick={() => setEligibility([...eligibility, { kind: "PLAN", targetId: "", mode: "INCLUDE" }])} className="text-[10.5px] font-bold text-[#FF3F6C]">
                    + Add rule
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">Empty means the whole channel. Add INCLUDE rows to limit, or EXCLUDE to block.</p>
                <div className="mt-2 space-y-2">
                  {eligibility.map((row, index) => (
                    <div key={index} className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={row.mode}
                        onChange={(event) => setEligibility(eligibility.map((item, at) => (at === index ? { ...item, mode: event.target.value as "INCLUDE" | "EXCLUDE" } : item)))}
                        className="h-8 rounded border border-[#E4E5E9] px-1.5 text-[10.5px]"
                      >
                        <option value="INCLUDE">Include</option>
                        <option value="EXCLUDE">Exclude</option>
                      </select>
                      <select
                        value={row.kind}
                        onChange={(event) => setEligibility(eligibility.map((item, at) => (at === index ? { ...item, kind: event.target.value } : item)))}
                        className="h-8 rounded border border-[#E4E5E9] px-1.5 text-[10.5px]"
                      >
                        {ELIGIBILITY_KINDS.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <input
                        value={row.targetId}
                        onChange={(event) => setEligibility(eligibility.map((item, at) => (at === index ? { ...item, targetId: event.target.value } : item)))}
                        placeholder="Target ID"
                        className="h-8 min-w-0 flex-1 rounded border border-[#E4E5E9] px-2 text-[10.5px]"
                      />
                      <button type="button" onClick={() => setEligibility(eligibility.filter((_, at) => at !== index))} className="text-[10.5px] font-bold text-[#d92c52]">
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                {plans.length > 0 && (
                  <div className="mt-3">
                    <p className="text-[10px] font-bold text-[#94969F]">Digital plans you can target</p>
                    <div className="mt-1 max-h-24 space-y-1 overflow-auto">
                      {plans.slice(0, 40).map((plan) => (
                        <button
                          key={plan.planId}
                          type="button"
                          onClick={() => setEligibility([...eligibility, { kind: "PLAN", targetId: plan.planId, mode: "INCLUDE" }])}
                          className="block w-full truncate rounded bg-[#F5F5F6] px-2 py-1 text-left text-[10.5px] text-[#535766] hover:bg-[#EFEFF1]"
                        >
                          + {plan.productName} — {plan.planName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-[4px] border border-[#EAEAEC] p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Advanced rules</p>
                  <button type="button" onClick={() => setRules([...rules, { type: "MIN_ORDER", threshold: 0, targets: "" }])} className="text-[10.5px] font-bold text-[#FF3F6C]">
                    + Add condition
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] leading-4 text-[#94969F]">
                  BUNDLE targets use KIND:ID (e.g. PLAN:abc, CATEGORY:xyz) and require at least the threshold number of matching lines.
                </p>
                <div className="mt-2 space-y-2">
                  {rules.map((rule, index) => (
                    <div key={index} className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={rule.type}
                        onChange={(event) => setRules(rules.map((item, at) => (at === index ? { ...item, type: event.target.value } : item)))}
                        className="h-8 rounded border border-[#E4E5E9] px-1.5 text-[10.5px]"
                      >
                        {RULE_TYPES.map((value) => (
                          <option key={value} value={value}>
                            {value.replace("_", " ")}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        value={rule.threshold}
                        onChange={(event) => setRules(rules.map((item, at) => (at === index ? { ...item, threshold: Number(event.target.value) } : item)))}
                        className="h-8 w-24 rounded border border-[#E4E5E9] px-2 text-[10.5px]"
                        title={rule.type === "MIN_ORDER" ? "Minimum order in paisa" : "Required matching lines"}
                      />
                      <input
                        value={rule.targets}
                        onChange={(event) => setRules(rules.map((item, at) => (at === index ? { ...item, targets: event.target.value } : item)))}
                        placeholder="PLAN:id, CATEGORY:id"
                        className="h-8 min-w-0 flex-1 rounded border border-[#E4E5E9] px-2 text-[10.5px]"
                      />
                      <button type="button" onClick={() => setRules(rules.filter((_, at) => at !== index))} className="text-[10.5px] font-bold text-[#d92c52]">
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <label className="mt-3 block">
                  <span className="field-label">Loyalty tiers (optional)</span>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {TIERS.map((tier) => (
                      <label key={tier} className="flex items-center gap-1 text-[10.5px] font-semibold text-[#535766]">
                        <input
                          type="checkbox"
                          checked={form.loyaltyTiers.includes(tier)}
                          onChange={(event) =>
                            setForm({
                              ...form,
                              loyaltyTiers: event.target.checked ? [...form.loyaltyTiers, tier] : form.loyaltyTiers.filter((value) => value !== tier),
                            })
                          }
                          className="accent-[#FF3F6C]"
                        />
                        {tier}
                      </label>
                    ))}
                  </div>
                </label>
                <label className="mt-2 block">
                  <span className="field-label">Terms shown to customers</span>
                  <input value={form.terms} onChange={(event) => setForm({ ...form, terms: event.target.value })} className="field-input" maxLength={1000} />
                </label>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="submit" disabled={busy} className="h-10 rounded-[4px] bg-[#FF3F6C] px-5 text-[12px] font-extrabold text-white disabled:opacity-60">
                {busy ? "Saving…" : editingId ? "Save changes" : "Create coupon"}
              </button>
              <button type="button" onClick={() => resetForm()} disabled={busy} className="h-10 rounded-[4px] border border-[#E4E5E9] px-5 text-[12px] font-bold text-[#535766]">
                Cancel
              </button>
              <span className="text-[11px] text-[#94969F]">Set Status to ACTIVE to let customers use it now; DRAFT keeps it hidden.</span>
            </div>
          </form>

          {summary?.abuse?.length ? (
            <div className="rounded-[4px] border border-[#F3D6A0] bg-[#FFFBF2] p-4">
              <p className="text-[11px] font-extrabold uppercase tracking-[.08em] text-[#8a5a00]">Abuse signals</p>
              <p className="mt-1 text-[11px] text-[#8a5a00]">Same phone number on multiple accounts that redeemed promotions. Review manually; nothing is blocked automatically.</p>
              <ul className="mt-2 space-y-1 text-[11.5px] text-[#535766]">
                {summary.abuse.map((row) => (
                  <li key={row.phone}>
                    {row.phone} — {row.accounts} accounts, {row.redemptions} redemptions ({row.campaigns.join(", ")})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#EAEAEC] px-3 py-2.5">
              <span className="text-[11px] font-bold text-[#535766]">Filter by tag</span>
              <input value={tagFilter} onChange={(event) => setTagFilter(event.target.value)} placeholder="e.g. Eid" className="h-8 w-44 rounded border border-[#E4E5E9] px-2 text-[11px]" />
              {tagFilter ? <button type="button" onClick={() => setTagFilter("")} className="text-[11px] font-bold text-[#FF3F6C] underline">Clear</button> : null}
            </div>
            <table className="w-full min-w-[980px] text-left text-[11.5px]">
              <thead className="bg-[#F5F5F6] text-[10px] uppercase tracking-[.08em] text-[#94969F]">
                <tr>
                  <th className="px-3 py-2.5">Campaign</th>
                  <th className="px-3 py-2.5">Rule</th>
                  <th className="px-3 py-2.5">Window</th>
                  <th className="px-3 py-2.5">Usage</th>
                  <th className="px-3 py-2.5">Discount given</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F2F4]">
                {campaigns.filter((campaign) => !tagFilter.trim() || campaign.tags.some((tag) => tag.toLowerCase().includes(tagFilter.trim().toLowerCase()))).map((campaign) => (
                  <tr key={campaign.id} className="align-top">
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-[#282C3F]">{campaign.name}</p>
                      <p className="text-[10.5px] text-[#94969F]">
                        {campaign.channel} · {campaign.ownerType === "SELLER" ? "Seller coupon" : "Platform"} · {campaign.autoApply ? "automatic" : campaign.walletVisible ? "wallet code" : "code required"}
                      </p>
                      {campaign.tags.length ? <p className="mt-0.5 text-[10px] text-[#94969F]">{campaign.tags.join(" · ")}</p> : null}
                    </td>
                    <td className="px-3 py-2.5">
                      {campaign.kind === "PERCENT"
                        ? `${campaign.value}%`
                        : campaign.kind === "BUY_X_GET_Y"
                          ? `Buy ${campaign.buyQuantity ?? "?"} Get ${campaign.getQuantity ?? "?"} (${campaign.getDiscountPercent}% off)`
                          : campaign.kind === "FIXED_PRICE"
                            ? `Fixed ${formatTaka(campaign.value)}`
                            : formatTaka(campaign.value)}
                      {campaign.maxDiscountPaisa ? <span className="block text-[10px] text-[#94969F]">max {formatTaka(campaign.maxDiscountPaisa)}</span> : null}
                      {campaign.minOrderPaisa !== "0" ? <span className="block text-[10px] text-[#94969F]">min {formatTaka(campaign.minOrderPaisa)}</span> : null}
                      {campaign.shippingDiscountPercent > 0 ? <span className="block text-[10px] text-[#94969F]">−{campaign.shippingDiscountPercent}% delivery</span> : null}
                      {!campaign.stackable ? <span className="block text-[10px] text-[#d92c52]">not stackable</span> : null}
                    </td>
                    <td className="px-3 py-2.5 text-[10.5px] text-[#535766]">
                      {campaign.startsAt ? formatDateTime(campaign.startsAt) : "Anytime"}
                      <span className="block text-[#94969F]">to {campaign.endsAt ? formatDateTime(campaign.endsAt) : "no end"}</span>
                    </td>
                    <td className="px-3 py-2.5 text-[10.5px] text-[#535766]">
                      {campaign.usedCount}
                      {campaign.totalUsageLimit ? ` / ${campaign.totalUsageLimit}` : ""}
                      <span className="block text-[#94969F]">
                        {campaign.codeCount} codes · {campaign.redemptionCount} redemptions
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-bold text-[#282C3F]">
                      {formatTaka(campaign.discountPaisa)}
                      <span className="block text-[10px] font-normal text-[#94969F]">{campaign.orders} orders</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${statusTone(campaign.status)}`}>{campaign.status}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {campaign.ownerType !== "SELLER" ? (
                          <>
                            <button type="button" onClick={() => edit(campaign)} className="rounded border border-[#E4E5E9] px-2 py-1 text-[10px] font-bold text-[#535766]">
                              Edit
                            </button>
                            {campaign.status === "ACTIVE" ? (
                          <button type="button" onClick={() => void setStatus(campaign, "PAUSED")} className="rounded border border-[#E4E5E9] px-2 py-1 text-[10px] font-bold text-[#8a5a00]">
                            Pause
                          </button>
                        ) : (
                          <button type="button" onClick={() => void setStatus(campaign, "ACTIVE")} className="rounded border border-[#E4E5E9] px-2 py-1 text-[10px] font-bold text-[#0b6b56]">
                            Activate
                          </button>
                        )}
                          <button
                            type="button"
                            onClick={() => setOpenCodes(openCodes === campaign.id ? null : campaign.id)}
                            className="rounded border border-[#E4E5E9] px-2 py-1 text-[10px] font-bold text-[#3155a6]"
                          >
                            Codes ({campaign.codes.length})
                          </button>
                          <button type="button" onClick={() => void deleteCampaign(campaign)} className="rounded border border-[#f3d2dc] px-2 py-1 text-[10px] font-bold text-[#c21e45]">
                            Delete
                          </button>
                          </>
                        ) : (
                          <span className="text-[10px] text-[#94969F]">Managed by seller</span>
                        )}
                      </div>
                      {openCodes === campaign.id && (
                        <div className="mt-2 w-[320px] rounded border border-[#EAEAEC] bg-[#FAFAFB] p-2">
                          <p className="text-[10px] font-extrabold uppercase tracking-[.08em] text-[#94969F]">Coupon code</p>
                          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                            <div className="col-span-2 flex gap-1.5">
                              <span className="flex h-8 shrink-0 items-center rounded border border-[#E4E5E9] bg-[#F5F5F6] px-1.5 font-mono text-[10.5px] font-bold text-[#535766]">ANAN_</span>
                              <input value={codeDraft.code} onChange={(event) => setCodeDraft({ ...codeDraft, code: event.target.value.toUpperCase().replace(/^ANAN_/, "") })} placeholder="SUMMER25" className="h-8 min-w-0 flex-1 rounded border border-[#E4E5E9] px-2 font-mono text-[10.5px]" />
                              <button type="button" onClick={generateCode} className="h-8 shrink-0 rounded bg-[#EEF4FF] px-2 text-[10px] font-bold text-[#3155a6]">
                                Generate code
                              </button>
                            </div>
                            <input value={codeDraft.prefix} onChange={(event) => setCodeDraft({ ...codeDraft, prefix: event.target.value })} placeholder="Prefix" className="h-8 rounded border border-[#E4E5E9] px-2 text-[10.5px]" />
                            <input type="number" min={1} max={500} value={codeDraft.count} onChange={(event) => setCodeDraft({ ...codeDraft, count: event.target.value })} placeholder="Count" className="h-8 rounded border border-[#E4E5E9] px-2 text-[10.5px]" />
                            <input type="number" min={0} value={codeDraft.totalUsageLimit} onChange={(event) => setCodeDraft({ ...codeDraft, totalUsageLimit: event.target.value })} placeholder="Total limit (0 = unlimited)" className="h-8 rounded border border-[#E4E5E9] px-2 text-[10.5px]" />
                            <input type="number" min={0} value={codeDraft.perCustomerLimit} onChange={(event) => setCodeDraft({ ...codeDraft, perCustomerLimit: event.target.value })} placeholder="Per user (0 = unlimited)" className="h-8 rounded border border-[#E4E5E9] px-2 text-[10.5px]" />
                          </div>
                          <button type="button" onClick={() => void generateCodes(campaign)} className="mt-1.5 h-8 w-full rounded bg-[#282C3F] text-[10.5px] font-bold text-white">
                            Generate / add codes
                          </button>
                          <ul className="mt-2 max-h-32 space-y-1 overflow-auto">
                            {campaign.codes.map((code) => (
                              <li key={code.id} className="flex items-center justify-between gap-1 rounded bg-white px-2 py-1">
                                <span className={`font-mono text-[10.5px] ${code.isActive ? "text-[#282C3F]" : "text-[#94969F] line-through"}`}>{code.code}</span>
                                {code.isActive ? (
                                  <button type="button" onClick={() => void revokeCode(code.id)} className="text-[9.5px] font-bold text-[#d92c52]">
                                    Revoke
                                  </button>
                                ) : (
                                  <span className="text-[9.5px] text-[#94969F]">revoked</span>
                                )}
                              </li>
                            ))}
                            {!campaign.codes.length && <li className="text-[10px] text-[#94969F]">No codes yet.</li>}
                          </ul>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!campaigns.length && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-[11.5px] text-[#94969F]">
                      No campaigns yet. Create the first one above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "redemptions" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select value={redemptionStatus} onChange={(event) => setRedemptionStatus(event.target.value)} className="h-9 rounded-[4px] border border-[#E4E5E9] px-2 text-[11.5px]">
              <option value="">All statuses</option>
              <option value="RESERVED">Reserved (unpaid)</option>
              <option value="REDEEMED">Redeemed (paid)</option>
              <option value="RELEASED">Released</option>
            </select>
            <p className="text-[10.5px] text-[#94969F]">A reservation becomes final only with verified payment; released means the usage was returned.</p>
          </div>
          <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
            <table className="w-full min-w-[900px] text-left text-[11.5px]">
              <thead className="bg-[#F5F5F6] text-[10px] uppercase tracking-[.08em] text-[#94969F]">
                <tr>
                  <th className="px-3 py-2.5">Campaign / code</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Order</th>
                  <th className="px-3 py-2.5">Discount</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F2F4]">
                {redemptions.map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-[#282C3F]">{row.campaign.name}</p>
                      <p className="font-mono text-[10px] text-[#94969F]">{row.codeSnapshot ?? row.promoCode?.code ?? "–"}</p>
                    </td>
                    <td className="px-3 py-2.5 text-[#535766]">{row.customer ? row.customer.name ?? row.customer.phone : "–"}</td>
                    <td className="px-3 py-2.5 font-mono text-[10px] text-[#535766]">{row.orderKey}</td>
                    <td className="px-3 py-2.5 font-bold text-[#282C3F]">{formatTaka(row.discountPaisa)}</td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${row.status === "REDEEMED" ? "bg-[#E9F8F3] text-[#0b6b56]" : row.status === "RESERVED" ? "bg-[#FFF7E8] text-[#8a5a00]" : "bg-[#F5F5F6] text-[#535766]"}`}>{row.status}</span>
                      {row.releaseReason && <span className="block text-[9.5px] text-[#94969F]">{row.releaseReason}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-[10px] text-[#94969F]">{formatDateTime(row.committedAt ?? row.reservedAt)}</td>
                  </tr>
                ))}
                {!redemptions.length && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-[11.5px] text-[#94969F]">
                      No redemptions in this view.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
          <table className="w-full min-w-[760px] text-left text-[11.5px]">
            <thead className="bg-[#F5F5F6] text-[10px] uppercase tracking-[.08em] text-[#94969F]">
              <tr>
                <th className="px-3 py-2.5">Action</th>
                <th className="px-3 py-2.5">Campaign</th>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Actor</th>
                <th className="px-3 py-2.5">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F2F4]">
              {audit.map((row) => (
                <tr key={row.id}>
                  <td className="px-3 py-2.5 font-bold text-[#282C3F]">{row.action.replaceAll("_", " ")}</td>
                  <td className="px-3 py-2.5 text-[#535766]">{row.campaignName ?? "–"}</td>
                  <td className="px-3 py-2.5 font-mono text-[10px] text-[#535766]">{row.code ?? "–"}</td>
                  <td className="px-3 py-2.5 font-mono text-[9.5px] text-[#94969F]">{row.actorUserId ?? "system"}</td>
                  <td className="px-3 py-2.5 text-[10px] text-[#94969F]">{formatDateTime(row.createdAt)}</td>
                </tr>
              ))}
              {!audit.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-[11.5px] text-[#94969F]">
                    No admin changes recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
