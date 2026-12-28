"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Power, RefreshCw, Truck } from "lucide-react";
import { toast } from "@/components/toast";
import { CourierLogo } from "@/components/courier-logo";
import { CourierLogoButtons } from "@/components/courier-config";
import {
  FieldError, MoneyBreakdown, apiJson, errorsFromPayload, fieldClass, labelClass, statusLabel, taka, toPaisa, type FieldErrors, type Money,
} from "@/components/delivery-system-shared";

type Partner = any;

function PartnerForm({ initial, onSave, busy }: { initial?: Partner; onSave: (body: any) => Promise<FieldErrors | null>; busy: boolean }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [zones, setZones] = useState<string[]>(initial?.coverageZones ?? ["ALL_BANGLADESH"]);
  const [districts, setDistricts] = useState((initial?.coverageDistricts ?? []).join(", "));
  const [inside, setInside] = useState(initial?.baseRateInsidePaisa ? String(Number(initial.baseRateInsidePaisa) / 100) : "");
  const [outside, setOutside] = useState(initial?.baseRateOutsidePaisa ? String(Number(initial.baseRateOutsidePaisa) / 100) : "");
  const [priority, setPriority] = useState(String(initial?.priority ?? 100));
  const [environment, setEnvironment] = useState(initial?.environment ?? "production");
  const [errors, setErrors] = useState<FieldErrors>({});
  const toggleZone = (z: string) => setZones((cur) => cur.includes(z) ? cur.filter((x) => x !== z) : [...cur, z]);
  const submit = async () => {
    const next: FieldErrors = {};
    if (name.trim().length < 2) next.name = "Give the partner a name. / নাম দিন।";
    if (initial?.kind !== "BUILTIN" && !/^01[3-9]\d{8}$/.test(phone.replace(/[^\d]/g, "").replace(/^880/, "0"))) next.phone = "Enter a valid Bangladeshi mobile, e.g. 01XXXXXXXXX.";
    if (!zones.length) next.coverageZones = "Pick at least one coverage zone. / কমপক্ষে একটি জোন বেছে নিন।";
    setErrors(next);
    if (Object.keys(next).length) return;
    const serverErrors = await onSave({
      name: name.trim(), phone: phone.trim(), coverageZones: zones,
      coverageDistricts: districts.split(",").map((d: string) => d.trim()).filter(Boolean),
      baseRateInsidePaisa: inside ? toPaisa(inside) : null,
      baseRateOutsidePaisa: outside ? toPaisa(outside) : null,
      priority: Number.parseInt(priority, 10) || 100, environment,
    });
    if (serverErrors) setErrors(serverErrors);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Partner name / নাম
        <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(errors.name)} className={fieldClass(Boolean(errors.name))} placeholder="e.g. Mirpur Riders" />
        <FieldError message={errors.name} />
      </label>
      <label className={labelClass}>Phone / ফোন
        <input value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={Boolean(errors.phone)} className={fieldClass(Boolean(errors.phone))} placeholder="01XXXXXXXXX" />
        <FieldError message={errors.phone} />
      </label>
      <div>
        <span className={labelClass}>Coverage zones / কভারেজ জোন</span>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {["INSIDE_DHAKA", "OUTSIDE_DHAKA", "ALL_BANGLADESH"].map((z) => (
            <button key={z} type="button" onClick={() => toggleZone(z)} aria-pressed={zones.includes(z)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${zones.includes(z) ? "border-brand-600 bg-brand-50 text-brand-700" : "border-[#EAEAEC] text-[#535766]"}`}>
              {statusLabel(z)}
            </button>
          ))}
        </div>
        <FieldError message={errors.coverageZones} />
      </div>
      <label className={labelClass}>Districts only (comma separated, optional)
        <input value={districts} onChange={(e) => setDistricts(e.target.value)} className={fieldClass()} placeholder="Gazipur, Narayanganj" />
      </label>
      <label className={labelClass}>Base rate inside Dhaka (৳)
        <input value={inside} onChange={(e) => setInside(e.target.value)} inputMode="decimal" className={fieldClass(Boolean(errors.baseRateInsidePaisa))} />
        <FieldError message={errors.baseRateInsidePaisa} />
      </label>
      <label className={labelClass}>Base rate outside Dhaka (৳)
        <input value={outside} onChange={(e) => setOutside(e.target.value)} inputMode="decimal" className={fieldClass(Boolean(errors.baseRateOutsidePaisa))} />
        <FieldError message={errors.baseRateOutsidePaisa} />
      </label>
      <label className={labelClass}>Priority (1 = tried first)
        <input value={priority} onChange={(e) => setPriority(e.target.value)} inputMode="numeric" aria-invalid={Boolean(errors.priority)} className={fieldClass(Boolean(errors.priority))} />
        <FieldError message={errors.priority} />
      </label>
      <label className={labelClass}>Mode
        <select value={environment} onChange={(e) => setEnvironment(e.target.value)} className={fieldClass()}>
          <option value="production">Production</option>
          <option value="sandbox">Sandbox</option>
        </select>
      </label>
      <div className="sm:col-span-2">
        <button type="button" disabled={busy} onClick={() => void submit()} className="h-10 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold uppercase tracking-wide text-white disabled:opacity-50">
          {initial ? "Save partner" : "Add partner"}
        </button>
      </div>
    </div>
  );
}

export function AdminDeliveryPartners() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [globalPolicy, setGlobalPolicy] = useState<any>(null);
  const [sellerOverrides, setSellerOverrides] = useState<any[]>([]);
  const [moneyItems, setMoneyItems] = useState<any[]>([]);
  const [queueMsg, setQueueMsg] = useState("");

  const load = useCallback(async () => {
    const [p, perm, money] = await Promise.all([
      apiJson("/api/admin/delivery/partners"),
      apiJson("/api/admin/delivery/permissions"),
      apiJson("/api/admin/delivery/money"),
    ]);
    if (p.res.status === 401) { window.location.assign("/admin/login"); return; }
    setPartners(p.payload.partners ?? []);
    setGlobalPolicy(perm.payload.global ?? perm.payload.policy?.global ?? null);
    setSellerOverrides(perm.payload.sellers ?? perm.payload.policy?.sellers ?? []);
    setMoneyItems(money.payload.items ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const savePartner = async (id: string | null, body: any): Promise<FieldErrors | null> => {
    setBusy(true);
    const { res, payload } = await apiJson(id ? `/api/admin/delivery/partners/${id}` : "/api/admin/delivery/partners", {
      method: id ? "PATCH" : "POST", body: JSON.stringify(body),
    });
    setBusy(false);
    if (!res.ok) return errorsFromPayload(payload);
    toast(payload.message ?? "Partner saved");
    setEditing(null); setAdding(false);
    await load();
    return null;
  };

  const ownOn = Boolean(globalPolicy?.allowSellerOwnCredentials && globalPolicy?.allowSellerCourierConnection);
  const toggleOwn = async () => {
    const next = !ownOn;
    const { res, payload } = await apiJson("/api/admin/delivery/permissions/global", {
      method: "PATCH",
      body: JSON.stringify({ allowSellerOwnCredentials: next, allowSellerCourierConnection: next, note: next ? "Admin enabled seller own integration" : "Admin disabled seller own integration" }),
    });
    if (!res.ok) { toast(payload.message ?? "Could not change the switch", "error"); return; }
    toast(next ? "Seller own integration ON" : "Seller own integration OFF — platform partners only");
    await load();
  };

  return (
    <div className="space-y-5">
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><Power size={17} className="text-brand-600" /> Seller own delivery integration</h2>
            <p className="mt-1 max-w-2xl text-[12.5px] leading-5 text-[#535766]">
              Master switch for sellers connecting their own courier accounts, RedX pickup stores and own rider/partners.
              <b> OFF:</b> seller own-integration UI is hidden, backend refuses own-credential booking/store/partner calls, auto-booking uses platform partners only.
              Saved seller data is preserved; in-flight parcels keep tracking. Per-seller override can switch one seller off while global is on.
            </p>
          </div>
          <button type="button" onClick={() => void toggleOwn()} aria-pressed={ownOn}
            className={`flex h-11 items-center gap-2 rounded-full px-4 text-[12px] font-extrabold uppercase tracking-wide text-white ${ownOn ? "bg-emerald-600" : "bg-rose-600"}`}>
            <span className="h-3 w-3 rounded-full bg-white" /> {ownOn ? "On" : "Off"}
          </button>
        </div>
        {sellerOverrides.length ? (
          <ul className="mt-3 divide-y divide-[#EAEAEC] text-[12px]">
            {sellerOverrides.map((s) => (
              <li key={s.sellerId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-bold text-[#282C3F]">{s.storeName}</span>
                <span className="text-[#535766]">Override: {s.allowOwnCredentials === false ? "own integration OFF for this seller" : s.allowOwnCredentials === true ? "allowed (global still governs)" : "follows global"}</span>
                <button type="button" className="font-bold text-brand-700"
                  onClick={() => void (async () => {
                    await apiJson(`/api/admin/delivery/permissions/sellers/${s.sellerId}`, {
                      method: "PUT", body: JSON.stringify({ allowOwnCredentials: s.allowOwnCredentials === false ? null : false }),
                    });
                    await load();
                  })()}>
                  {s.allowOwnCredentials === false ? "Clear override" : "Switch this seller off"}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-[12px] text-[#5F636E]">No per-seller overrides. The global switch applies to every seller.</p>}
      </section>

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><Truck size={17} className="text-brand-600" /> Delivery partners · ডেলিভারি পার্টনার</h2>
          <div className="flex gap-2">
            <button type="button" className="flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase text-[#282C3F]"
              onClick={() => void (async () => {
                const { payload } = await apiJson("/api/admin/delivery/auto-booking/process", { method: "POST", body: "{}" });
                setQueueMsg(payload.message ?? "");
              })()}>
              <RefreshCw size={13} /> Run auto-booking queue
            </button>
            <button type="button" onClick={() => setAdding((v) => !v)} className="h-9 rounded-[4px] bg-brand-600 px-4 text-[11px] font-extrabold uppercase text-white">
              {adding ? "Close" : "Add custom partner"}
            </button>
          </div>
        </div>
        {queueMsg ? <p className="mt-2 text-[12px] font-semibold text-emerald-700">{queueMsg}</p> : null}
        <p className="mt-1 text-[12px] text-[#535766]">Built-in couriers (RedX/Pathao/Steadfast/…) book through the courier API; custom/manual partners (own rider fleet, local courier) are assigned by hand. Credentials are never shown — only configured/not-configured status.</p>
        {adding ? <div className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-4"><PartnerForm busy={busy} onSave={(body) => savePartner(null, body)} /></div> : null}
        <div className="mt-4"><CourierLogoButtons partners={partners} hrefFor={(p) => `/admin/delivery/partners/${p.id}`} /></div>
        <div className="mt-4 space-y-3">
          {partners.map((p) => (
            <article key={p.id} className="rounded-[4px] border border-[#EAEAEC] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CourierLogo provider={p.provider} name={p.name} />
                  <div>
                  <h3 className="text-[14px] font-extrabold text-[#282C3F]">
                    {p.name} <span className="ml-1 rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#535766]">{p.kind === "BUILTIN" ? p.provider : "Custom / manual"}</span>
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${p.enabled ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{p.enabled ? "Enabled" : "Disabled"}</span>
                    <span className="ml-1 rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#535766]">{p.environment}</span>
                    {p.ownerType === "SELLER" ? <span className="ml-1 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-brand-700">Seller: {p.storeName}</span> : null}
                  </h3>
                  <p className="mt-1 text-[12px] text-[#535766]">
                    Priority {p.priority} · Zones {(p.coverageZones ?? []).map(statusLabel).join(", ")}
                    {p.coverageDistricts?.length ? ` · Districts ${p.coverageDistricts.join(", ")}` : ""}
                    {p.phone ? ` · ${p.phone}` : ""}
                    {p.baseRateInsidePaisa ? ` · Inside ${taka(p.baseRateInsidePaisa)}` : ""}
                    {p.baseRateOutsidePaisa ? ` · Outside ${taka(p.baseRateOutsidePaisa)}` : ""}
                  </p>
                  <p className="mt-1 text-[11.5px] text-[#5F636E]">{p.credentialDetail}</p>
                  <p className="mt-0.5 text-[11.5px] text-[#5F636E]">
                    Webhook: {p.webhookPath ? `${p.webhookPath} (${p.webhookConfigured ? "secret configured" : "secret NOT configured"})` : "manual — no webhook"}
                    {p.lastTestStatus ? ` · Last test ${p.lastTestStatus}` : ""}
                  </p>
                  {p.stats ? (
                    <p className="mt-1 text-[12px] font-semibold text-[#282C3F]">
                      Parcels {p.stats.parcels} · Delivered {p.stats.delivered}{p.stats.deliveredPercent !== null ? ` (${p.stats.deliveredPercent}%)` : ""}
                      {p.stats.avgDeliveryDays !== null ? ` · Avg ${p.stats.avgDeliveryDays} days` : ""}
                      {" "}· COD pending {taka(p.stats.codPendingPaisa)} ({p.stats.codPendingCount})
                    </p>
                  ) : null}
                  <Link className="mt-1.5 inline-block text-[11px] font-extrabold uppercase text-brand-700" href={`/admin/delivery/partners/${p.id}`}>Open full config →</Link>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="h-8 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase"
                    onClick={() => void (async () => {
                      const { payload } = await apiJson(`/api/admin/delivery/partners/${p.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !p.enabled }) });
                      toast(payload.message ?? "Saved"); await load();
                    })()}>{p.enabled ? "Disable" : "Enable"}</button>
                  <button type="button" className="h-8 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase"
                    onClick={() => void (async () => {
                      const { payload } = await apiJson(`/api/admin/delivery/partners/${p.id}/test`, { method: "POST", body: "{}" });
                      toast(payload.message ?? "Test done", payload.ok ? "success" : "error"); await load();
                    })()}>Test connection</button>
                  <button type="button" className="h-8 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase"
                    onClick={() => setEditing(editing === p.id ? null : p.id)}>Edit</button>
                  {p.kind !== "BUILTIN" ? (
                    <button type="button" className="h-8 rounded-[4px] border border-rose-200 px-3 text-[11px] font-extrabold uppercase text-rose-700"
                      onClick={() => void (async () => {
                        const { res, payload } = await apiJson(`/api/admin/delivery/partners/${p.id}`, { method: "DELETE" });
                        toast(payload.message ?? "Deleted", res.ok ? "success" : "error"); await load();
                      })()}>Delete</button>
                  ) : null}
                </div>
              </div>
              {editing === p.id ? <div className="mt-4 rounded-[4px] bg-[#FAFAFB] p-4"><PartnerForm initial={p} busy={busy} onSave={(body) => savePartner(p.id, body)} /></div> : null}
            </article>
          ))}
          {!partners.length ? <p className="py-6 text-center text-sm text-[#535766]">No partners yet.</p> : null}
        </div>
      </section>

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <h2 className="text-[15px] font-extrabold text-[#282C3F]">Per-order delivery money · অর্ডারভিত্তিক ডেলিভারি হিসাব</h2>
        <p className="mt-1 text-[12px] text-[#535766]">Mismatch flags appear when collected/remitted COD differs from expected. Open a shipment for the full breakdown and override actions.</p>
        <div className="mt-3 space-y-3">
          {moneyItems.slice(0, 20).map((item) => (
            <div key={item.sellerOrderId}>
              <p className="mb-1.5 text-[12px] font-bold text-[#282C3F]">
                {item.storeName} · {statusLabel(item.status)}
                {item.shipment ? ` · ${item.shipment.courierName} ${item.shipment.trackingNumber || ""}` : " · not booked"}
                {" "}<Link className="text-brand-700 underline" href={`/admin/delivery/shipments/${item.sellerOrderId}`}>Open shipment</Link>
              </p>
              <MoneyBreakdown money={item.money as Money} compact />
            </div>
          ))}
          {!moneyItems.length ? <p className="text-[12px] text-[#535766]">No active shipments yet.</p> : null}
        </div>
      </section>
    </div>
  );
}
