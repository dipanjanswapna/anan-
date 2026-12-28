"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Lock, MapPin } from "lucide-react";
import { toast } from "@/components/toast";
import { CourierLogo } from "@/components/courier-logo";
import {
  FieldError, apiJson, errorsFromPayload, fieldClass, labelClass, statusLabel, taka, toPaisa, type FieldErrors,
} from "@/components/delivery-system-shared";

/**
 * Full courier config page. Admin: credential status (masked), mode,
 * zones, rates, pickup stores, webhook, priority, enable/disable, test,
 * stats — all editable. Seller (ANAN Delivery): same facts visible,
 * Admin-only controls locked/hidden; seller configures only allowed
 * parts (their RedX pickup stores live in My Courier Partners).
 */
export function CourierConfig({ scope, partnerKey }: { scope: "admin" | "seller"; partnerKey: string }) {
  const [partner, setPartner] = useState<any>(null);
  const [stores, setStores] = useState<any[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ priority: "", inside: "", outside: "", environment: "production", zones: [] as string[] });

  const load = useCallback(async () => {
    const { res, payload } = await apiJson(`/api/${scope}/delivery/partners`);
    if (res.status === 401) { window.location.assign(scope === "admin" ? "/admin/login" : "/seller/login"); return; }
    const found = (payload.partners ?? []).find((p: any) => p.id === partnerKey || p.provider === partnerKey.toUpperCase());
    setPartner(found ?? null);
    if (found) {
      setForm({
        priority: String(found.priority ?? 100),
        inside: found.baseRateInsidePaisa ? String(Number(found.baseRateInsidePaisa) / 100) : "",
        outside: found.baseRateOutsidePaisa ? String(Number(found.baseRateOutsidePaisa) / 100) : "",
        environment: found.environment ?? "production",
        zones: found.coverageZones ?? [],
      });
      if (found.provider === "REDX") {
        const url = scope === "admin" ? "/api/admin/delivery/redx/pickup-stores" : "/api/seller/delivery/redx/pickup-stores";
        const storesRes = await apiJson(url);
        setStores(storesRes.payload.stores ?? storesRes.payload.sellerStores ?? []);
      }
    }
  }, [scope, partnerKey]);
  useEffect(() => { void load(); }, [load]);

  if (!partner) return <p className="p-6 text-sm text-[#535766]">Loading courier config…</p>;
  const isAdmin = scope === "admin";

  const save = async () => {
    const next: FieldErrors = {};
    const priority = Number.parseInt(form.priority, 10);
    if (!Number.isInteger(priority) || priority < 1 || priority > 999) next.priority = "Priority must be 1–999 (1 = tried first).";
    if (!form.zones.length) next.coverageZones = "Pick at least one coverage zone.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy("save");
    const { res, payload } = await apiJson(`/api/admin/delivery/partners/${partner.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        priority, environment: form.environment, coverageZones: form.zones,
        baseRateInsidePaisa: form.inside ? toPaisa(form.inside) : null,
        baseRateOutsidePaisa: form.outside ? toPaisa(form.outside) : null,
      }),
    });
    setBusy("");
    if (!res.ok) { setErrors(errorsFromPayload(payload)); return; }
    toast(payload.message ?? "Courier config saved");
    await load();
  };

  const toggleZone = (z: string) => setForm((f) => ({ ...f, zones: f.zones.includes(z) ? f.zones.filter((x) => x !== z) : [...f.zones, z] }));

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center gap-4">
        <CourierLogo provider={partner.provider} name={partner.name} size="lg" />
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">
            {isAdmin ? "Admin courier config" : "ANAN Delivery (Admin) courier"}
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold text-[#282C3F]">{partner.name}</h1>
          <p className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-extrabold uppercase">
            <span className={`rounded-full px-2 py-0.5 ${partner.enabled ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{partner.enabled ? "Enabled" : "Disabled"}</span>
            <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[#535766]">{partner.environment}</span>
            <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[#535766]">Priority {partner.priority}</span>
            {partner.kind === "BUILTIN" ? <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[#535766]">API courier</span> : <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[#535766]">Manual partner</span>}
          </p>
        </div>
        <Link href={isAdmin ? "/admin/delivery/partners" : "/seller/delivery"} className="ml-auto text-[12px] font-extrabold text-brand-700">
          ← All couriers
        </Link>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
          <h2 className="text-[14px] font-extrabold text-[#282C3F]">Connection &amp; webhook</h2>
          <dl className="mt-3 space-y-2 text-[12.5px]">
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Credentials</dt><dd className="text-right font-bold text-[#282C3F]">{partner.credentialConfigured ? "Configured (masked)" : "Not configured"}</dd></div>
            <p className="text-[11.5px] text-[#5F636E]">{partner.credentialDetail}</p>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Mode</dt><dd className="font-bold capitalize">{partner.environment}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Webhook URL path</dt><dd className="font-mono text-[11.5px] font-bold">{partner.webhookPath ?? "Manual — no webhook"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Webhook secret</dt><dd className="font-bold">{partner.webhookPath ? (partner.webhookConfigured ? "Configured" : "NOT configured") : "—"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Last test</dt><dd className="font-bold">{partner.lastTestStatus ?? "Never tested"}{partner.lastTestedAt ? ` · ${new Date(partner.lastTestedAt).toLocaleString("en-BD")}` : ""}</dd></div>
          </dl>
          {isAdmin ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={busy === "test"} className="h-9 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase disabled:opacity-50"
                onClick={() => void (async () => {
                  setBusy("test");
                  const { payload } = await apiJson(`/api/admin/delivery/partners/${partner.id}/test`, { method: "POST", body: "{}" });
                  setBusy("");
                  toast(payload.message ?? "Test done", payload.ok ? "success" : "error");
                  await load();
                })()}>Test connection</button>
              <button type="button" className="h-9 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase"
                onClick={() => void (async () => {
                  const { payload } = await apiJson(`/api/admin/delivery/partners/${partner.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !partner.enabled }) });
                  toast(payload.message ?? "Saved");
                  await load();
                })()}>{partner.enabled ? "Disable courier" : "Enable courier"}</button>
            </div>
          ) : (
            <p className="mt-4 flex items-start gap-1.5 text-[11.5px] font-semibold text-[#5F636E]">
              <Lock size={13} className="mt-0.5 shrink-0" /> Credentials, mode, priority and enable/disable are Admin-only. You see the status; ANAN Admin configures them.
            </p>
          )}
          {partner.stats ? (
            <div className="mt-5 border-t border-[#EAEAEC] pt-4">
              <h3 className="text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Stats</h3>
              <p className="mt-2 text-[12.5px] font-semibold text-[#282C3F]">
                Parcels {partner.stats.parcels} · Delivered {partner.stats.delivered}
                {partner.stats.deliveredPercent !== null ? ` (${partner.stats.deliveredPercent}%)` : ""}
                {partner.stats.avgDeliveryDays !== null ? ` · Avg ${partner.stats.avgDeliveryDays} days` : ""}
                {" "}· COD pending {taka(partner.stats.codPendingPaisa)} ({partner.stats.codPendingCount})
              </p>
            </div>
          ) : null}
        </section>

        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
          <h2 className="text-[14px] font-extrabold text-[#282C3F]">Zones, rates &amp; priority</h2>
          {isAdmin ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <span className={labelClass}>Coverage zones</span>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {["INSIDE_DHAKA", "OUTSIDE_DHAKA", "ALL_BANGLADESH"].map((z) => (
                    <button key={z} type="button" onClick={() => toggleZone(z)} aria-pressed={form.zones.includes(z)}
                      className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${form.zones.includes(z) ? "border-brand-600 bg-brand-50 text-brand-700" : "border-[#EAEAEC] text-[#535766]"}`}>{statusLabel(z)}</button>
                  ))}
                </div>
                <FieldError message={errors.coverageZones} />
              </div>
              <label className={labelClass}>Base rate inside Dhaka (৳)
                <input value={form.inside} onChange={(e) => setForm((f) => ({ ...f, inside: e.target.value }))} inputMode="decimal" className={fieldClass()} />
              </label>
              <label className={labelClass}>Base rate outside Dhaka (৳)
                <input value={form.outside} onChange={(e) => setForm((f) => ({ ...f, outside: e.target.value }))} inputMode="decimal" className={fieldClass()} />
              </label>
              <label className={labelClass}>Priority (1 = tried first)
                <input value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} inputMode="numeric"
                  aria-invalid={Boolean(errors.priority)} className={fieldClass(Boolean(errors.priority))} />
                <FieldError message={errors.priority} />
              </label>
              <label className={labelClass}>Mode
                <select value={form.environment} onChange={(e) => setForm((f) => ({ ...f, environment: e.target.value }))} className={fieldClass()}>
                  <option value="production">Production</option>
                  <option value="sandbox">Sandbox</option>
                </select>
              </label>
              <div className="sm:col-span-2">
                <button type="button" disabled={busy === "save"} onClick={() => void save()} className="h-10 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold uppercase text-white disabled:opacity-50">
                  {busy === "save" ? "Saving…" : "Save config"}
                </button>
              </div>
            </div>
          ) : (
            <dl className="mt-3 space-y-2 text-[12.5px]">
              <div className="flex justify-between gap-3"><dt className="text-[#535766]">Coverage</dt><dd className="font-bold">{(partner.coverageZones ?? []).map(statusLabel).join(", ")}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-[#535766]">Base rate inside Dhaka</dt><dd className="font-bold">{partner.baseRateInsidePaisa ? taka(partner.baseRateInsidePaisa) : "Platform fee policy"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-[#535766]">Base rate outside Dhaka</dt><dd className="font-bold">{partner.baseRateOutsidePaisa ? taka(partner.baseRateOutsidePaisa) : "Platform fee policy"}</dd></div>
              <p className="flex items-start gap-1.5 text-[11.5px] font-semibold text-[#5F636E]"><Lock size={13} className="mt-0.5 shrink-0" /> Zones, rates and priority are set by ANAN Admin. Your own fee mode is in ANAN Delivery → delivery fee steps.</p>
            </dl>
          )}

          {partner.provider === "REDX" ? (
            <div className="mt-5 border-t border-[#EAEAEC] pt-4">
              <h3 className="flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wide text-brand-600"><MapPin size={14} /> RedX pickup stores</h3>
              {stores.length ? (
                <ul className="mt-2 divide-y divide-[#F5F5F6] text-[12.5px]">
                  {stores.slice(0, 10).map((s: any) => (
                    <li key={s.id} className="py-2">
                      <b className="text-[#282C3F]">{s.name}</b> · RedX ID {s.redxStoreId ?? s.id}
                      {s.isDefault ? <span className="ml-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">Default</span> : null}
                      <span className="block text-[11px] text-[#5F636E]">{s.address ?? ""} {s.areaName ? `· ${s.areaName}` : ""} {s.accountLabelEn ? `· ${s.accountLabelEn}` : ""}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-[12px] text-[#535766]">No pickup stores recorded yet.</p>}
              {!isAdmin ? (
                <p className="mt-2 text-[11.5px] text-[#5F636E]">Create/manage your RedX pickup stores in <Link className="font-extrabold text-brand-700" href="/seller/delivery/my-couriers">My Courier Partners</Link> (when Admin allows seller integration).</p>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

/** Logo button grid of Admin-offered couriers. */
export function CourierLogoButtons({ partners, hrefFor }: { partners: any[]; hrefFor: (p: any) => string }) {
  const couriers = partners.filter((p) => p.kind === "BUILTIN" || p.provider);
  if (!couriers.length) return null;
  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="text-[15px] font-extrabold text-[#282C3F]">ANAN couriers · ANAN-এর কুরিয়ার</h2>
      <p className="mt-1 text-[12px] text-[#535766]">Tap a courier to open its full config — status, zones, rates, pickup stores, webhook and stats.</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {couriers.map((p) => (
          <Link key={p.id} href={hrefFor(p)}
            className="flex flex-col items-center gap-2 rounded-[4px] border border-[#EAEAEC] p-3 text-center transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-sm">
            <CourierLogo provider={p.provider} name={p.name} />
            <span className="text-[12px] font-extrabold text-[#282C3F]">{p.name}</span>
            <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase ${p.enabled ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
              {p.enabled ? "Enabled" : "Disabled"} · {p.environment}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
