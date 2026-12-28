"use client";

import { useCallback, useEffect, useState } from "react";
import { Calculator, History } from "lucide-react";
import { toast } from "@/components/toast";
import { AdminDeliveryGovernance } from "@/components/delivery-charge-settings";
import {
  DeterminationChain, FieldError, apiJson, errorsFromPayload, fieldClass, labelClass, taka, toPaisa, type FieldErrors,
} from "@/components/delivery-system-shared";

type Preview = {
  customerPaysPaisa: string; sellerBearsPaisa: string; platformBearsPaisa: string;
  baseFeePaisa: string; weightFeePaisa: string; grossFeePaisa: string; waivedPaisa: string; codFeePaisa: string;
  settingMode: string; settingErrors: Array<{ field: string; message: string }>;
  chain: Array<{ step: string; labelEn: string; labelBn: string; detailEn: string; detailBn: string }>;
  noteEn: string; noteBn: string;
};

async function fetchPreview(scope: "admin" | "seller", body: Record<string, unknown>): Promise<Preview | null> {
  const { res, payload } = await apiJson(`/api/${scope}/delivery/fee-preview`, { method: "POST", body: JSON.stringify(body) });
  if (!res.ok) return null;
  return payload.preview as Preview;
}

/** Admin fee control centre: PR140 governance controls + live preview
 * calculator (same engine as checkout) + determination chain + history. */
export function AdminFeeCentre() {
  const [zone, setZone] = useState("INSIDE_DHAKA");
  const [weightKg, setWeightKg] = useState("1");
  const [orderValue, setOrderValue] = useState("500");
  const [payment, setPayment] = useState("COD");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [history, setHistory] = useState<any[]>([]);

  const run = useCallback(async () => {
    setPreview(await fetchPreview("admin", {
      zone, weightGrams: Math.round(Number.parseFloat(weightKg || "0") * 1000),
      orderValuePaisa: toPaisa(orderValue) || "0", paymentMethod: payment,
    }));
  }, [zone, weightKg, orderValue, payment]);

  useEffect(() => { void run(); }, [run]);
  useEffect(() => {
    void (async () => {
      const { payload } = await apiJson("/api/admin/delivery/fee-history");
      setHistory(payload.history ?? []);
    })();
  }, []);

  return (
    <div className="space-y-5">
      <AdminDeliveryGovernance />
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
          <Calculator size={16} className="text-brand-600" /> Live preview calculator · লাইভ প্রিভিউ
        </h3>
        <p className="mt-1 text-[12px] text-[#535766]">Same pricing engine as checkout. Zone + weight + order value → final fee and who bears the shortfall.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          <label className={labelClass}>Zone / জোন
            <select value={zone} onChange={(e) => setZone(e.target.value)} className={fieldClass()}>
              <option value="INSIDE_DHAKA">Inside Dhaka / ঢাকার ভিতরে</option>
              <option value="OUTSIDE_DHAKA">Outside Dhaka / ঢাকার বাইরে</option>
            </select>
          </label>
          <label className={labelClass}>Weight (kg) / ওজন
            <input value={weightKg} onChange={(e) => setWeightKg(e.target.value)} inputMode="decimal" className={fieldClass()} />
          </label>
          <label className={labelClass}>Order value (৳) / অর্ডারের মূল্য
            <input value={orderValue} onChange={(e) => setOrderValue(e.target.value)} inputMode="decimal" className={fieldClass()} />
          </label>
          <label className={labelClass}>Payment / পেমেন্ট
            <select value={payment} onChange={(e) => setPayment(e.target.value)} className={fieldClass()}>
              <option value="COD">Cash on delivery</option>
              <option value="PREPAID">Prepaid online</option>
            </select>
          </label>
        </div>
        {preview ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-[4px] bg-[#FAFAFB] p-3"><p className="text-[11px] font-bold text-[#535766]">Customer pays / কাস্টমার দেবে</p><p className="text-xl font-extrabold text-[#282C3F]">{taka(preview.customerPaysPaisa)}</p><p className="text-[11px] text-[#535766]">base {taka(preview.baseFeePaisa)} + weight {taka(preview.weightFeePaisa)} − waived {taka(preview.waivedPaisa)} + COD fee {taka(preview.codFeePaisa)}</p></div>
              <div className="rounded-[4px] bg-[#FAFAFB] p-3"><p className="text-[11px] font-bold text-[#535766]">Seller bears / সেলার বহন করবে</p><p className="text-xl font-extrabold text-[#282C3F]">{taka(preview.sellerBearsPaisa)}</p></div>
              <div className="rounded-[4px] bg-[#FAFAFB] p-3"><p className="text-[11px] font-bold text-[#535766]">Platform bears / ANAN বহন করবে</p><p className="text-xl font-extrabold text-[#282C3F]">{taka(preview.platformBearsPaisa)}</p></div>
            </div>
            <div className="mt-4"><DeterminationChain chain={preview.chain} /></div>
            <p className="mt-3 text-[11.5px] text-[#5F636E]">{preview.noteEn} {preview.noteBn}</p>
          </>
        ) : <p className="mt-3 text-[12px] text-[#535766]">Preview unavailable — check the values above.</p>}
      </section>
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]"><History size={16} className="text-brand-600" /> Fee change history · পরিবর্তনের ইতিহাস</h3>
        {history.length ? (
          <ul className="mt-3 divide-y divide-[#EAEAEC]">
            {history.map((h) => (
              <li key={h.id} className="py-2 text-[12px] text-[#535766]">
                <span className="font-bold text-[#282C3F]">{h.action === "DELIVERY_CHARGE_POLICY_UPDATED" ? "Policy updated" : "Zone rate updated"}</span>
                {" · "}{h.actor} · {new Date(h.createdAt).toLocaleString("en-BD")}
                <span className="block truncate text-[11px] text-[#5F636E]">{JSON.stringify(h.metadata)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-[12px] text-[#535766]">No fee changes recorded yet. Saving policy or zone rates above writes an audit entry here.</p>}
      </section>
    </div>
  );
}

const MODES = [
  { value: "PLATFORM", en: "Platform rate", bn: "ANAN-এর রেট", help: "ANAN admin decides the fee by zone + weight." },
  { value: "OWN_FLAT", en: "My own flat rate per zone", bn: "জোন অনুযায়ী আমার ফ্ল্যাট রেট", help: "You set inside/outside Dhaka fees inside Admin bounds; any shortfall vs platform gross is deducted from your payable." },
  { value: "FREE", en: "Always free delivery", bn: "সবসময় ফ্রি ডেলিভারি", help: "Customer pays no delivery fee; you bear the waived fee." },
  { value: "FREE_ABOVE", en: "Free above an order amount", bn: "নির্দিষ্ট অঙ্কের উপরে ফ্রি", help: "Free when the order reaches your amount; you bear the waived fee." },
] as const;

/**
 * Seller delivery-fee determination, first-class step-by-step:
 * 1 mode → 2 rates within Admin bounds (inline red-mark validation) →
 * 3 live preview table (sample orders) → 4 save (new orders only).
 * Hidden when Admin disabled seller own-integration/override.
 */
export function SellerFeeSteps() {
  const [visible, setVisible] = useState<boolean | null>(null);
  const [policy, setPolicy] = useState<any>(null);
  const [mode, setMode] = useState("PLATFORM");
  const [inside, setInside] = useState("");
  const [outside, setOutside] = useState("");
  const [freeAbove, setFreeAbove] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [samples, setSamples] = useState<Array<{ label: string; preview: Preview | null }>>([]);
  const [busy, setBusy] = useState(false);
  const [savedNote, setSavedNote] = useState("");

  useEffect(() => {
    void (async () => {
      const [status, charge] = await Promise.all([
        apiJson("/api/seller/delivery/own-integration"),
        apiJson("/api/seller/delivery/charge-setting"),
      ]);
      if (status.res.status === 401) { window.location.assign("/seller/login"); return; }
      const feeVisible = status.payload.feeSectionVisible !== false && charge.payload.policy?.sellerOverrideAllowed !== false;
      setVisible(feeVisible);
      setPolicy(charge.payload.policy ?? null);
      const s = charge.payload.setting ?? {};
      setMode(s.mode ?? "PLATFORM");
      setInside(s.insideDhakaFeePaisa ? String(Number(s.insideDhakaFeePaisa) / 100) : "");
      setOutside(s.outsideDhakaFeePaisa ? String(Number(s.outsideDhakaFeePaisa) / 100) : "");
      setFreeAbove(s.freeAbovePaisa ? String(Number(s.freeAbovePaisa) / 100) : "");
    })();
  }, []);

  const draftSetting = useCallback(() => ({
    mode,
    insideDhakaFeePaisa: mode === "OWN_FLAT" ? toPaisa(inside) || null : null,
    outsideDhakaFeePaisa: mode === "OWN_FLAT" ? toPaisa(outside) || null : null,
    freeAbovePaisa: mode === "FREE_ABOVE" ? toPaisa(freeAbove) || null : null,
  }), [mode, inside, outside, freeAbove]);

  const validate = useCallback((): FieldErrors => {
    const next: FieldErrors = {};
    if (!policy) return next;
    const min = Number(policy.sellerMinFeePaisa) / 100;
    const max = Number(policy.sellerMaxFeePaisa) / 100;
    const check = (field: string, value: string, label: string) => {
      const n = Number.parseFloat(value);
      if (!value || !Number.isFinite(n)) next[field] = `Enter your ${label} delivery charge in taka. / টাকায় লিখুন।`;
      else if (n < min) next[field] = `Minimum allowed is ৳${min}. / সর্বনিম্ন ৳${min}।`;
      else if (n > max) next[field] = `Maximum allowed is ৳${max}. / সর্বোচ্চ ৳${max}।`;
    };
    if (mode === "OWN_FLAT") { check("insideDhakaFeePaisa", inside, "inside-Dhaka"); check("outsideDhakaFeePaisa", outside, "outside-Dhaka"); }
    if (mode === "FREE_ABOVE" && !(Number.parseFloat(freeAbove) > 0)) next.freeAbovePaisa = "Enter the order amount above which delivery is free. / যে অঙ্কের উপরে ফ্রি হবে তা লিখুন।";
    return next;
  }, [policy, mode, inside, outside, freeAbove]);

  useEffect(() => {
    if (!visible) return;
    setErrors(validate());
    const timer = setTimeout(() => {
      void (async () => {
        const cases = [
          { label: "৳500 · Inside Dhaka · 1kg", zone: "INSIDE_DHAKA", weightGrams: 1000, orderValuePaisa: "50000" },
          { label: "৳1,000 · Inside Dhaka · 1kg", zone: "INSIDE_DHAKA", weightGrams: 1000, orderValuePaisa: "100000" },
          { label: "৳2,000 · Outside Dhaka · 3kg", zone: "OUTSIDE_DHAKA", weightGrams: 3000, orderValuePaisa: "200000" },
          { label: "৳500 · Outside Dhaka · 3kg", zone: "OUTSIDE_DHAKA", weightGrams: 3000, orderValuePaisa: "50000" },
        ];
        const rows = await Promise.all(cases.map(async (c) => ({
          label: c.label,
          preview: await fetchPreview("seller", { ...c, paymentMethod: "COD", draftSellerSetting: draftSetting() }),
        })));
        setSamples(rows);
      })();
    }, 350);
    return () => clearTimeout(timer);
  }, [visible, validate, draftSetting]);

  if (visible === null) return <p className="py-6 text-center text-sm text-[#535766]">Loading delivery fee settings…</p>;
  if (!visible) {
    return (
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <h2 className="text-[15px] font-extrabold text-[#282C3F]">Delivery fee · ডেলিভারি ফি</h2>
        <p className="mt-2 text-[12.5px] leading-5 text-[#535766]">
          ANAN Admin has switched off seller delivery-fee override, so the <b>platform rate applies</b> to your orders.
          Your saved fee settings are preserved and will return if Admin re-enables them.
          <span className="block">অ্যাডমিন সেলারের ফি ওভাররাইড বন্ধ করেছেন, তাই প্ল্যাটফর্ম রেটই প্রযোজ্য। সংরক্ষিত সেটিং মুছে যায়নি।</span>
        </p>
      </section>
    );
  }

  const save = async () => {
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true); setSavedNote("");
    const { res, payload } = await apiJson("/api/seller/delivery/charge-setting", {
      method: "PATCH", body: JSON.stringify(draftSetting()),
    });
    setBusy(false);
    if (!res.ok) { setErrors(errorsFromPayload(payload)); return; }
    setSavedNote("Saved. Applies to new orders only — existing orders keep the fee snapshot from checkout. / সংরক্ষিত। শুধু নতুন অর্ডারে প্রযোজ্য।");
    toast("Delivery fee saved");
  };

  const chain = samples[0]?.preview?.chain ?? [];
  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="text-[15px] font-extrabold text-[#282C3F]">Your delivery fee — step by step · আপনার ডেলিভারি ফি ধাপে ধাপে</h2>
      <p className="mt-1 text-[12px] text-[#535766]">
        Admin bounds: ৳{policy ? Number(policy.sellerMinFeePaisa) / 100 : 0}–৳{policy ? Number(policy.sellerMaxFeePaisa) / 100 : 0} per zone.
        Included weight {policy?.includedWeightGrams ?? 1000}g. Changes apply to <b>new orders only</b>.
      </p>

      <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 1 · Choose mode / মোড বেছে নিন</h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {MODES.map((m) => (
          <button key={m.value} type="button" onClick={() => setMode(m.value)}
            className={`rounded-[4px] border p-3 text-left transition ${mode === m.value ? "border-brand-600 bg-brand-50 ring-2 ring-brand-100" : "border-[#EAEAEC] hover:border-brand-300"}`}
            aria-pressed={mode === m.value}>
            <span className="block text-[13px] font-extrabold text-[#282C3F]">{m.en}</span>
            <span className="block text-[11.5px] font-bold text-[#535766]">{m.bn}</span>
            <span className="mt-1 block text-[11.5px] leading-4 text-[#535766]">{m.help}</span>
          </button>
        ))}
      </div>
      <FieldError message={errors.mode} />

      <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 2 · Enter rates / রেট লিখুন</h3>
      {mode === "OWN_FLAT" ? (
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Inside Dhaka fee (৳) / ঢাকার ভিতরে
            <input value={inside} onChange={(e) => setInside(e.target.value)} inputMode="decimal" aria-invalid={Boolean(errors.insideDhakaFeePaisa)} className={fieldClass(Boolean(errors.insideDhakaFeePaisa))} placeholder="60" />
            <FieldError message={errors.insideDhakaFeePaisa} />
          </label>
          <label className={labelClass}>Outside Dhaka fee (৳) / ঢাকার বাইরে
            <input value={outside} onChange={(e) => setOutside(e.target.value)} inputMode="decimal" aria-invalid={Boolean(errors.outsideDhakaFeePaisa)} className={fieldClass(Boolean(errors.outsideDhakaFeePaisa))} placeholder="120" />
            <FieldError message={errors.outsideDhakaFeePaisa} />
          </label>
        </div>
      ) : mode === "FREE_ABOVE" ? (
        <label className={`${labelClass} mt-2 max-w-xs`}>Free above order amount (৳) / যে অঙ্কের উপরে ফ্রি
          <input value={freeAbove} onChange={(e) => setFreeAbove(e.target.value)} inputMode="decimal" aria-invalid={Boolean(errors.freeAbovePaisa)} className={fieldClass(Boolean(errors.freeAbovePaisa))} placeholder="1000" />
          <FieldError message={errors.freeAbovePaisa} />
        </label>
      ) : (
        <p className="mt-2 text-[12px] text-[#535766]">{mode === "FREE" ? "No rate to enter — you bear the waived platform fee on every order." : "No rate to enter — ANAN platform zone + weight pricing applies."}</p>
      )}

      <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 3 · Live preview / লাইভ প্রিভিউ</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-[12px]">
          <thead><tr className="border-b border-[#EAEAEC] text-[#5e526d]">
            <th className="py-2 pr-3 font-bold">Sample order</th>
            <th className="py-2 pr-3 font-bold">Customer pays</th>
            <th className="py-2 pr-3 font-bold">You bear</th>
            <th className="py-2 font-bold">Platform bears</th>
          </tr></thead>
          <tbody>
            {samples.map((row) => (
              <tr key={row.label} className="border-b border-[#F5F5F6]">
                <td className="py-2 pr-3 font-semibold text-[#282C3F]">{row.label}</td>
                <td className="py-2 pr-3 font-extrabold text-[#282C3F]">{row.preview ? taka(row.preview.customerPaysPaisa) : "—"}</td>
                <td className="py-2 pr-3">{row.preview ? taka(row.preview.sellerBearsPaisa) : "—"}</td>
                <td className="py-2">{row.preview ? taka(row.preview.platformBearsPaisa) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-[#5F636E]">Courier actual cost is recorded after booking and shown in the shipment money breakdown; it never changes what the customer already paid.</p>
      {chain.length ? <div className="mt-4"><DeterminationChain chain={chain} /></div> : null}

      <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Step 4 · Save / সংরক্ষণ</h3>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={() => void save()}
          className="h-10 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold uppercase tracking-wide text-white disabled:opacity-50">
          {busy ? "Saving…" : "Save delivery fee"}
        </button>
        {savedNote ? <p className="text-[12px] font-semibold text-emerald-700">{savedNote}</p> : null}
      </div>
    </section>
  );
}
