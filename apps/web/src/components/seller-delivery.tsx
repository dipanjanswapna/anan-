"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, LoaderCircle, Truck } from "lucide-react";
import { BangladeshAddressPicker, type GeoPatch } from "@/components/bangladesh-address-picker";
import { toast } from "@/components/toast";
import { SellerFreeDelivery } from "@/components/seller-free-delivery";
import { SellerCouriers } from "@/components/seller-couriers";
import { SellerPathaoLocations } from "@/components/seller-pathao-locations";
import { SellerPickupBatches } from "@/components/seller-pickup-batches";
import { SellerBulkBooking } from "@/components/seller-bulk-booking";
import { SellerDeliveryOps } from "@/components/seller-delivery-ops";
import { SellerDeliverySystem } from "@/components/seller-delivery-system";

type Identifiers = {
  pathaoStoreId?: string;
  pathaoCityId?: number;
  pathaoZoneId?: number;
  pathaoAreaId?: number;
  redxStoreId?: string;
  redxPickupAreaId?: number;
  redxDeliveryAreaId?: number;
  carrybeeStoreId?: string;
  ecourierCity?: string;
  ecourierThana?: string;
  ecourierArea?: string;
  ecourierZip?: string;
  division?: string;
  district?: string;
  upazila?: string;
  area?: string;
  postalCode?: string;
  divisionId?: number;
  districtId?: number;
  upazilaId?: number;
  postcodeId?: number;
};

const field = "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";

function numInput(value: number | undefined) {
  return value === undefined ? "" : String(value);
}
function parseNum(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function takaText(paisaText: string | null | undefined) {
  if (!paisaText) return null;
  const paisa = Number(paisaText);
  return Number.isFinite(paisa) ? `৳${(paisa / 100).toLocaleString("en-US")}` : null;
}

export function SellerDelivery({ section = "anan" }: { section?: "anan" | "mine" }) {
  const [ownEnabled, setOwnEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/seller/delivery/own-integration", { cache: "no-store" }).catch(() => null);
      const payload = res ? await res.json().catch(() => ({})) : {};
      setOwnEnabled(Boolean(payload.ownIntegrationEnabled));
    })();
  }, []);
  const [values, setValues] = useState<Identifiers>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [redxAreas, setRedxAreas] = useState<Array<{ id: number; name: string; postCode?: number; divisionName?: string }>>([]);
  const [redxStores, setRedxStores] = useState<Array<{ id: number; name: string; address: string }>>([]);
  const [redxBusy, setRedxBusy] = useState("");
  const [redxError, setRedxError] = useState("");
  const [redxNewStore, setRedxNewStore] = useState({ name: "", phone: "", address: "", areaId: "" });
  const [redxQuote, setRedxQuote] = useState<{ deliveryChargePaisa: string; codChargePaisa: string; totalPaisa: string } | null>(null);
  const [redxQuoteCod, setRedxQuoteCod] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/seller/delivery/identifiers", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/seller/login");
      return;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load delivery details.");
    setValues((payload.identifiers ?? {}) as Identifiers);
  }, []);

  useEffect(() => {
    void load()
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load delivery details."))
      .finally(() => setLoading(false));
  }, [load]);

  async function save() {
    setSaving(true);
    setError("");
try {
      const response = await fetch("/api/seller/delivery/identifiers", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Delivery details were not saved.");
      toast(payload.message ?? "Saved");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Delivery details were not saved.");
    } finally {
      setSaving(false);
    }
  }

  const set = (patch: Partial<Identifiers>) => setValues((current) => ({ ...current, ...patch }));

  /** Load areas and pickup stores from the seller's OWN REDX token. */
  async function loadRedxData() {
    setRedxBusy("load");
    setRedxError("");
    try {
      const [areasRes, storesRes] = await Promise.all([
        fetch("/api/seller/delivery/courier-accounts/redx/areas", { cache: "no-store" }),
        fetch("/api/seller/delivery/courier-accounts/redx/pickup-stores", { cache: "no-store" }),
      ]);
      const areasPayload = await areasRes.json().catch(() => ({}));
      const storesPayload = await storesRes.json().catch(() => ({}));
      if (!areasRes.ok) throw new Error(areasPayload.message || "REDX areas could not be loaded. Connect and test your REDX token first.");
      if (!storesRes.ok) throw new Error(storesPayload.message || "REDX pickup stores could not be loaded.");
      setRedxAreas(Array.isArray(areasPayload.areas) ? areasPayload.areas : []);
      setRedxStores(Array.isArray(storesPayload.stores) ? storesPayload.stores : []);
      toast(`Loaded your REDX areas and pickup stores.`);
    } catch (cause) {
      setRedxError(cause instanceof Error ? cause.message : "REDX data could not be loaded.");
    } finally {
      setRedxBusy("");
    }
  }

  async function createRedxStore() {
    setRedxBusy("create-store");
    setRedxError("");
    const areaId = parseNum(redxNewStore.areaId);
    if (!redxNewStore.name.trim() || redxNewStore.phone.trim().length < 6 || !redxNewStore.address.trim() || !areaId) {
      setRedxError("Fill REDX pickup store name, phone, address and area.");
      setRedxBusy("");
      return;
    }
    try {
      const response = await fetch("/api/seller/delivery/courier-accounts/redx/pickup-stores", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: redxNewStore.name.trim(), phone: redxNewStore.phone.trim(), address: redxNewStore.address.trim(), areaId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "REDX pickup store could not be created.");
      const storeId = String(payload.store?.id ?? "");
      if (storeId) set({ redxStoreId: storeId, redxPickupAreaId: areaId });
      setRedxQuote(null);
      toast(payload.message ?? "REDX pickup store created.");
      await loadRedxData();
    } catch (cause) {
      setRedxError(cause instanceof Error ? cause.message : "REDX pickup store could not be created.");
    } finally {
      setRedxBusy("");
    }
  }

  async function quoteRedx() {
    setRedxBusy("quote");
    setRedxError("");
    setRedxQuote(null);
    const deliveryAreaId = values.redxDeliveryAreaId;
    const pickupAreaId = values.redxPickupAreaId;
    if (!deliveryAreaId || !pickupAreaId) {
      setRedxError("Save a REDX delivery area and pickup area first, then quote.");
      setRedxBusy("");
      return;
    }
    const codTaka = Number(redxQuoteCod.replace(/[^0-9.]/g, "")) || 0;
    try {
      const response = await fetch("/api/seller/delivery/courier-accounts/redx/charge-quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deliveryAreaId, pickupAreaId, codAmountPaisa: Math.round(codTaka * 100), weightGrams: 500 }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "REDX charge quote failed.");
      setRedxQuote(payload);
    } catch (cause) {
      setRedxError(cause instanceof Error ? cause.message : "REDX charge quote failed.");
    } finally {
      setRedxBusy("");
    }
  }

  if (loading) {
    return (
      <div className="p-6">
        <p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading delivery details…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Seller Centre</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#282C3F]">{section === "mine" ? "My Courier Partners" : "ANAN Delivery (Admin)"}</h1>
        <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
          Save your courier store IDs once. When the Admin switches a courier on, you can book parcels with it from
          your orders. Pathao needs a store ID plus the recipient city and zone IDs from the Pathao merchant panel;
          REDX needs a delivery area ID; CarryBee needs a store ID; EcoCourier needs city, thana and area names.
        </p>
      </header>

      {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p> : null}

      <SellerDeliverySystem section={section} />
      {section === "anan" ? <SellerFreeDelivery /> : null}
      {section === "mine" && ownEnabled ? <SellerCouriers /> : null}
      {section === "mine" && ownEnabled ? <SellerPathaoLocations /> : null}
      {section === "anan" ? <SellerPickupBatches /> : null}
      {section === "mine" && ownEnabled ? <SellerBulkBooking /> : null}
      {section === "anan" ? <SellerDeliveryOps /> : null}

      {section === "mine" && ownEnabled ? (<>
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]"><Truck size={14} className="text-brand-600" /> Pathao</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Pathao store ID
            <input className={field} inputMode="numeric" placeholder="148430" value={values.pathaoStoreId ?? ""} onChange={(e) => set({ pathaoStoreId: e.target.value })} />
          </label>
          <label className={labelClass}>
            Default city ID
            <input className={field} inputMode="numeric" placeholder="1 (Dhaka)" value={numInput(values.pathaoCityId)} onChange={(e) => set({ pathaoCityId: parseNum(e.target.value) })} />
          </label>
          <label className={labelClass}>
            Default zone ID
            <input className={field} inputMode="numeric" placeholder="1" value={numInput(values.pathaoZoneId)} onChange={(e) => set({ pathaoZoneId: parseNum(e.target.value) })} />
          </label>
          <label className={labelClass}>
            Default area ID (optional)
            <input className={field} inputMode="numeric" placeholder="1" value={numInput(values.pathaoAreaId)} onChange={(e) => set({ pathaoAreaId: parseNum(e.target.value) })} />
          </label>
        </div>
      </section>

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]"><Truck size={14} className="text-brand-600" /> REDX</h2>
        <p className="mt-1 text-[11px] leading-4 text-[#93879f]">Connect your own REDX token in My Courier Partners, test it, then load your areas and pickup stores here. The IDs below are saved for your store only — every booking uses your token and your pickup store.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={redxBusy === "load"} onClick={() => void loadRedxData()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#EAEAEC] px-3 text-[11px] font-bold text-[#282C3F] disabled:opacity-50">{redxBusy === "load" ? <LoaderCircle size={13} className="animate-spin" /> : null} Load my REDX areas &amp; pickup stores</button>
        </div>
        {redxError ? <p className="mt-2 text-[11px] font-semibold text-rose-600">{redxError}</p> : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            REDX pickup store ID (optional)
            <input className={field} inputMode="numeric" list="redx-pickup-stores" placeholder={redxStores.length ? "Pick from your stores" : "504839"} value={values.redxStoreId ?? ""} onChange={(e) => set({ redxStoreId: e.target.value })} />
          </label>
          <label className={labelClass}>
            REDX delivery area ID
            <input className={field} inputMode="numeric" list="redx-areas" placeholder={redxAreas.length ? "Pick from your areas" : "1"} value={numInput(values.redxDeliveryAreaId)} onChange={(e) => set({ redxDeliveryAreaId: parseNum(e.target.value) })} />
          </label>
        </div>
        <datalist id="redx-pickup-stores">
          {redxStores.map((store) => <option key={store.id} value={String(store.id)}>{store.name} — {store.address}</option>)}
        </datalist>
        <datalist id="redx-areas">
          {redxAreas.map((area) => <option key={area.id} value={area.id}>{area.name}{area.postCode ? ` (${area.postCode})` : ""}</option>)}
        </datalist>
        {redxAreas.length ? <p className="mt-1.5 text-[10px] text-[#93879f]">{redxAreas.length} areas on your REDX account. Type to search, then pick one.</p> : null}

        <div className="mt-4 rounded-lg border border-[#EAEAEC] bg-[#FAFAFB] p-3">
          <p className="text-[11px] font-bold text-[#282C3F]">Create a REDX pickup store</p>
          <p className="mt-0.5 text-[10.5px] leading-4 text-[#93879f]">If you have no REDX pickup store yet, create one here. It is saved on your REDX account and this page fills your store ID.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className={labelClass}>Store name<input className={field} placeholder="ANAN Seller — Dhaka" value={redxNewStore.name} onChange={(e) => setRedxNewStore((s) => ({ ...s, name: e.target.value }))} /></label>
            <label className={labelClass}>Phone<input className={field} inputMode="tel" placeholder="01712345678" value={redxNewStore.phone} onChange={(e) => setRedxNewStore((s) => ({ ...s, phone: e.target.value }))} /></label>
            <label className={`${labelClass} sm:col-span-2`}>Address<input className={field} placeholder="House, road, area" value={redxNewStore.address} onChange={(e) => setRedxNewStore((s) => ({ ...s, address: e.target.value }))} /></label>
            <label className={labelClass}>Pickup area<input className={field} inputMode="numeric" list="redx-areas" placeholder={redxAreas.length ? "Pick from your areas" : "1"} value={redxNewStore.areaId} onChange={(e) => setRedxNewStore((s) => ({ ...s, areaId: e.target.value }))} /></label>
          </div>
          <button type="button" disabled={redxBusy === "create-store"} onClick={() => void createRedxStore()} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold text-[#282C3F] disabled:opacity-50">{redxBusy === "create-store" ? <LoaderCircle size={13} className="animate-spin" /> : null} Create pickup store on REDX</button>
        </div>

        <div className="mt-3 rounded-lg border border-[#EAEAEC] bg-[#FAFAFB] p-3">
          <p className="text-[11px] font-bold text-[#282C3F]">REDX charge check</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className={labelClass}>Pickup area ID<input className={field} inputMode="numeric" list="redx-areas" placeholder={redxAreas.length ? "Pick from your areas" : "1"} value={numInput(values.redxPickupAreaId)} onChange={(e) => set({ redxPickupAreaId: parseNum(e.target.value) })} /></label>
            <label className={labelClass}>COD amount (৳, optional)<input className={field} inputMode="decimal" placeholder="0" value={redxQuoteCod} onChange={(e) => setRedxQuoteCod(e.target.value)} /></label>
          </div>
          <button type="button" disabled={redxBusy === "quote"} onClick={() => void quoteRedx()} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold text-[#282C3F] disabled:opacity-50">{redxBusy === "quote" ? <LoaderCircle size={13} className="animate-spin" /> : null} Check REDX charge</button>
          {redxQuote ? <p className="mt-2 text-[11px] font-semibold text-[#535766]">Delivery {takaText(redxQuote.deliveryChargePaisa)} · COD {takaText(redxQuote.codChargePaisa)} · Total {takaText(redxQuote.totalPaisa)}</p> : null}
        </div>
      </section>

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]"><Truck size={14} className="text-brand-600" /> CarryBee</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            CarryBee store ID
            <input className={field} inputMode="numeric" placeholder="9922" value={values.carrybeeStoreId ?? ""} onChange={(e) => set({ carrybeeStoreId: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#282C3F]"><Truck size={14} className="text-brand-600" /> EcoCourier — pickup location</h2>
        <p className="mt-1 text-[11px] text-[#93879f]">Pick your real Bangladesh location. City becomes the district, thana becomes the upazila and area becomes the union or area you chose.</p>
        <div className="mt-3">
          <BangladeshAddressPicker
            value={values}
            onChange={(patch: GeoPatch) => set({
              ...(patch.division !== undefined ? { division: patch.division } : {}),
              ...(patch.district !== undefined ? { district: patch.district } : {}),
              ...(patch.upazila !== undefined ? { upazila: patch.upazila } : {}),
              ...(patch.area !== undefined ? { area: patch.area } : {}),
              ...(patch.postalCode !== undefined ? { postalCode: patch.postalCode } : {}),
              ...(patch.divisionId !== undefined ? { divisionId: patch.divisionId } : {}),
              ...(patch.districtId !== undefined ? { districtId: patch.districtId } : {}),
              ...(patch.upazilaId !== undefined ? { upazilaId: patch.upazilaId } : {}),
              ...(patch.postcodeId !== undefined ? { postcodeId: patch.postcodeId } : {}),
              ...(patch.district !== undefined ? { ecourierCity: patch.district } : {}),
              ...(patch.upazila !== undefined ? { ecourierThana: patch.upazila } : {}),
              ...(patch.area !== undefined ? { ecourierArea: patch.area } : {}),
              ...(patch.postalCode !== undefined ? { ecourierZip: patch.postalCode } : {}),
            })}
          />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            City (auto from district)
            <input className={field} placeholder="Dhaka" value={values.ecourierCity ?? ""} onChange={(e) => set({ ecourierCity: e.target.value })} />
          </label>
          <label className={labelClass}>
            Thana (auto from upazila)
            <input className={field} placeholder="Dhanmondi" value={values.ecourierThana ?? ""} onChange={(e) => set({ ecourierThana: e.target.value })} />
          </label>
          <label className={labelClass}>
            Area (auto)
            <input className={field} placeholder="Dhanmondi 15" value={values.ecourierArea ?? ""} onChange={(e) => set({ ecourierArea: e.target.value })} />
          </label>
          <label className={labelClass}>
            Postcode (auto)
            <input className={field} inputMode="numeric" placeholder="1209" value={values.ecourierZip ?? ""} onChange={(e) => set({ ecourierZip: e.target.value })} />
          </label>
        </div>
      </section>

      <button
        type="button"
        disabled={saving}
        onClick={() => void save()}
        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#282C3F] px-5 text-[11px] font-extrabold text-white disabled:opacity-60"
      >
        {saving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Save delivery details
      </button>
      </>) : null}
    </div>
  );
}
