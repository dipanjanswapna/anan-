"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { Check, KeyRound, LoaderCircle, Package, RefreshCw, Truck } from "lucide-react";
import { AdminDeliveryPricing } from "./admin-delivery-pricing";
import { AdminDeliveryOps } from "./admin-delivery-ops";
import { AdminWorkerHealth } from "./admin-worker-health";
import { AdminDeliveryNav } from "./admin-delivery-nav";

type CourierSetting = {
  provider: string;
  slug: string;
  label: string;
  enabled: boolean;
  environment: string;
  storeId: string;
  storeName: string;
  hasCredentials: boolean;
  webhookConfigured: boolean;
  webhookPath: string | null;
  updatedAt: string;
};
type Overview = { couriers: CourierSetting[]; counts: { activeShipments: number; bookedLast24h: number } };

const field = "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";

export function AdminDelivery() {
  const [data, setData] = useState<Overview | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CourierSetting>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
    const load = useCallback(async () => {
    const response = await fetch("/api/admin/delivery/overview", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/admin/login");
      return;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load delivery settings.");
    const next = payload as Overview;
    setData(next);
    setDrafts(Object.fromEntries(next.couriers.map((courier) => [courier.provider, { ...courier }])));
  }, []);

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load delivery settings."));
  }, [load]);

  async function save(provider: string, patch: Partial<CourierSetting>) {
    const draft = drafts[provider];
    if (!draft) return;
    const next = { ...draft, ...patch };
    setDrafts((current) => ({ ...current, [provider]: next }));
    setBusy(provider);
    setError("");
    try {
      const response = await fetch(`/api/admin/delivery/settings/${provider}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled: next.enabled,
          environment: next.environment,
          storeId: next.storeId,
          storeName: next.storeName,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The delivery setting was not saved.");
      toast(payload.message ?? "Saved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The delivery setting was not saved.");
    } finally {
      setBusy("");
    }
  }

  if (!data) {
    return (
      <div className="p-6">
        {error ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading delivery settings…</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <AdminDeliveryNav />
      <AdminWorkerHealth />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Delivery</p>
          <h1 className="mt-1 text-2xl font-extrabold text-[#282C3F]">Delivery partners</h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            Switch a courier on and sellers can book parcels with it during checkout flow. A courier can only be
            switched on when its API keys are set in the server environment. Seller store IDs (Pathao, REDX,
            CarryBee, EcoCourier locations) are saved by each seller in Seller Centre → Delivery details.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load().catch(() => setError("Unable to refresh."))}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold text-[#5e526d]"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </header>

      {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p> : null}
      

      <AdminDeliveryPricing />
    <AdminDeliveryOps />

      <div className="flex flex-wrap gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f4f0fa] px-3 py-1.5 text-[11px] font-bold text-[#282C3F]">
          <Package size={12} /> {data.counts.activeShipments} active parcels
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f4f0fa] px-3 py-1.5 text-[11px] font-bold text-[#282C3F]">
          {data.counts.bookedLast24h} booked in the last 24h
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.couriers.map((courier) => {
          const draft = drafts[courier.provider] ?? courier;
          const canEnable = draft.hasCredentials;
          return (
            <section key={courier.provider} className={`rounded-[4px] border bg-white p-4 ${draft.enabled ? "border-emerald-200" : "border-[#EAEAEC]"}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]">
                  <Truck size={14} className="text-brand-600" /> {courier.label}
                </h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enabled}
                  aria-label={`Enable ${courier.label}`}
                  disabled={busy === courier.provider || !canEnable}
                  title={canEnable ? undefined : `Add ${courier.label} keys to the server environment first`}
                  onClick={() => void save(courier.provider, { enabled: !draft.enabled })}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${draft.enabled ? "bg-emerald-500" : "bg-[#d8d2e2]"} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${draft.enabled ? "left-[22px]" : "left-0.5"}`} />
                </button>
              </div>
              <p className={`mt-1 text-[10px] font-bold uppercase tracking-[.1em] ${draft.enabled ? "text-emerald-700" : "text-[#5F636E]"}`}>
                {draft.enabled ? "On · sellers can book" : "Off · hidden from sellers"}
              </p>
              <p className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-bold ${courier.hasCredentials ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
                <KeyRound size={10} /> {courier.hasCredentials ? "API keys set" : "API keys missing"}
              </p>

              <div className="mt-3 space-y-2">
                <label className={labelClass}>
                  Mode
                  <select
                    className={field}
                    value={draft.environment}
                    onChange={(event) => setDrafts((current) => ({ ...current, [courier.provider]: { ...draft, environment: event.target.value } }))}
                  >
                    <option value="production">Production</option>
                    <option value="sandbox">Sandbox / test</option>
                    <option value="development">Development</option>
                  </select>
                </label>
                <label className={labelClass}>
                  Store ID (optional)
                  <input
                    className={field}
                    maxLength={80}
                    placeholder="Pickup store id"
                    value={draft.storeId}
                    onChange={(event) => setDrafts((current) => ({ ...current, [courier.provider]: { ...draft, storeId: event.target.value } }))}
                  />
                </label>
                <label className={labelClass}>
                  Store name (optional)
                  <input
                    className={field}
                    maxLength={120}
                    placeholder="Store name for pickup"
                    value={draft.storeName}
                    onChange={(event) => setDrafts((current) => ({ ...current, [courier.provider]: { ...draft, storeName: event.target.value } }))}
                  />
                </label>
                {courier.webhookPath ? (
                  <p className="rounded-lg bg-[#fcfbfe] px-2.5 py-2 text-[10px] leading-4 text-[#8b7f9b]">
                    Webhook: <span className="font-mono">{courier.webhookPath}</span>
                    <span className={courier.webhookConfigured ? "text-emerald-700" : "text-amber-800"}>
                      {" "}· {courier.webhookConfigured ? "secret set" : "set the webhook secret env var"}
                    </span>
                  </p>
                ) : (
                  <p className="rounded-lg bg-[#fcfbfe] px-2.5 py-2 text-[10px] leading-4 text-[#8b7f9b]">No webhook — sellers refresh status on demand.</p>
                )}
                <button
                  type="button"
                  disabled={busy === courier.provider}
                  onClick={() => void save(courier.provider, {})}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#282C3F] text-[11px] font-extrabold text-white disabled:opacity-60"
                >
                  {busy === courier.provider ? <LoaderCircle size={12} className="animate-spin" /> : <Check size={12} />} Save {courier.label}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
