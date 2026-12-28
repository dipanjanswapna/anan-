"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MapPin, Package, Printer, Truck } from "lucide-react";
import { toast } from "@/components/toast";
import {
  FieldError, apiJson, errorsFromPayload, fieldClass, labelClass, statusLabel, taka, toPaisa, type FieldErrors,
} from "@/components/delivery-system-shared";
import { SellerFeeSteps } from "@/components/delivery-fee-centre";
import { CourierLogoButtons } from "@/components/courier-config";

/**
 * Seller delivery is two separate pages, never mixed:
 * - "anan": ANAN Delivery (Admin) — platform couriers, fee steps, dashboard.
 * - "mine": My Courier Partners — own partners/integration/pickup stores.
 *   Disappears entirely when Admin disables seller own integration.
 */
export function SellerDeliverySystem({ section = "anan" }: { section?: "anan" | "mine" }) {
  const [ownEnabled, setOwnEnabled] = useState<boolean | null>(null);
  const [dashboard, setDashboard] = useState<any>(null);
  const [partners, setPartners] = useState<any[]>([]);
  const [addingPartner, setAddingPartner] = useState(false);

  const load = useCallback(async () => {
    const [status, dash, parts] = await Promise.all([
      apiJson("/api/seller/delivery/own-integration"),
      apiJson("/api/seller/delivery/dashboard"),
      apiJson("/api/seller/delivery/partners"),
    ]);
    if (status.res.status === 401) { window.location.assign("/seller/login"); return; }
    setOwnEnabled(Boolean(status.payload.ownIntegrationEnabled));
    setDashboard(dash.payload);
    setPartners(parts.payload.partners ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const counts = dashboard?.counts ?? {};
  const cards = [
    ["Pending pickup / পিকআপ বাকি", counts.pendingPickup ?? 0],
    ["In transit / পথে আছে", counts.inTransit ?? 0],
    ["Delivered / ডেলিভারি হয়েছে", counts.delivered ?? 0],
    ["Returned / ফেরত", counts.returned ?? 0],
    ["Awaiting booking / বুকিং বাকি", counts.awaitingBooking ?? 0],
    ["Auto-booking queued / অটো-বুকিং সারিতে", counts.autoQueued ?? 0],
  ] as const;

  if (section === "mine" && ownEnabled === false) {
    return (
      <section className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-5">
        <h2 className="text-[15px] font-extrabold text-[#282C3F]">My Courier Partners is switched off</h2>
        <p className="mt-1 text-[12.5px] leading-5 text-[#535766]">
          ANAN Admin has disabled seller own delivery integration, so this page is unavailable.
          Your saved courier accounts, RedX stores and partners are preserved.
          Delivery runs through <Link className="font-extrabold text-brand-700" href="/seller/delivery">ANAN Delivery (Admin)</Link>.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {section === "anan" ? <SellerFeeSteps /> : null}
      {section === "anan" ? (
        <CourierLogoButtons partners={partners} hrefFor={(p) => `/seller/delivery/couriers/${p.provider ?? p.id}`} />
      ) : null}

      {section === "anan" ? (
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><Truck size={17} className="text-brand-600" /> Delivery dashboard · ডেলিভারি ড্যাশবোর্ড</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {cards.map(([label, value]) => (
            <div key={label} className="rounded-[4px] bg-[#FAFAFB] p-3 text-center">
              <p className="text-xl font-extrabold text-[#282C3F]">{value}</p>
              <p className="mt-0.5 text-[10.5px] font-bold text-[#535766]">{label}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] font-semibold text-[#282C3F]">
          COD pending / COD বাকি: {taka(counts.codPendingPaisa ?? "0")} ({counts.codPendingCount ?? 0} parcels)
          <span className="block text-[11.5px] font-normal text-[#5F636E]">Pending collection → collected by courier → remitted → payable → paid (manual record). Delivered alone never means paid.</span>
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[12px]">
            <thead><tr className="border-b border-[#EAEAEC] text-[#5e526d]">
              <th className="py-2 pr-3 font-bold">Order</th><th className="py-2 pr-3 font-bold">Destination</th>
              <th className="py-2 pr-3 font-bold">Partner / tracking</th><th className="py-2 pr-3 font-bold">Status</th>
              <th className="py-2 pr-3 font-bold">COD</th><th className="py-2 font-bold">Actions</th>
            </tr></thead>
            <tbody>
              {(dashboard?.shipments ?? []).map((row: any) => (
                <tr key={row.sellerOrderId} className="border-b border-[#F5F5F6]">
                  <td className="py-2.5 pr-3">
                    <span className="font-bold text-[#282C3F]">{String(row.orderId).slice(-8).toUpperCase()}</span>
                    <span className="block text-[11px] text-[#5F636E]">{taka(row.productPaisa)} + delivery {taka(row.deliveryFeePaisa)} · {row.paymentMethod === "CASH_ON_DELIVERY" ? "COD" : "Prepaid"}{row.parcelReady ? " · packed" : " · not packed"}</span>
                  </td>
                  <td className="py-2.5 pr-3">{row.destinationDistrict ?? "—"}</td>
                  <td className="py-2.5 pr-3">
                    {row.shipment?.trackingNumber
                      ? <>{row.shipment.manualPartnerName ?? row.shipment.courierName}<span className="block font-mono text-[11px]">{row.shipment.trackingNumber}</span></>
                      : row.shipment?.autoBookingStatus === "QUEUED"
                        ? <span className="font-semibold text-amber-700">Auto-booking queued{row.shipment.nextAutoRetryAt ? ` · retry ${new Date(row.shipment.nextAutoRetryAt).toLocaleTimeString("en-BD")}` : ""}</span>
                        : "Not booked yet"}
                    {row.shipment?.lastAutoBookingError ? <span className="block max-w-[260px] text-[11px] text-rose-600">{row.shipment.lastAutoBookingError}</span> : null}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{statusLabel(row.shipment?.status ?? row.status)}</td>
                  <td className="py-2.5 pr-3">{row.cod ? `${statusLabel(row.cod.status)} · ${taka(row.cod.expectedPaisa)}` : "—"}</td>
                  <td className="py-2.5">
                    <span className="flex flex-wrap gap-2">
                      <Link className="font-extrabold text-brand-700" href={`/seller/delivery/shipments/${row.sellerOrderId}`}>Detail</Link>
                      <Link className="inline-flex items-center gap-1 font-extrabold text-brand-700" href={`/seller/delivery/shipments/${row.sellerOrderId}/label`}><Printer size={12} /> Label</Link>
                      {!row.shipment?.trackingNumber ? (
                        <button type="button" className="font-extrabold text-brand-700"
                          onClick={() => void (async () => {
                            const { payload } = await apiJson(`/api/seller/delivery/shipments/${row.sellerOrderId}/auto-book`, { method: "POST", body: "{}" });
                            toast(payload.message ?? (payload.booked ? "Booked automatically" : "Auto-booking queued"));
                            await load();
                          })()}>Auto-book now</button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!(dashboard?.shipments ?? []).length ? <p className="py-6 text-center text-sm text-[#535766]">No accepted orders yet. Accepted + packed parcels auto-book with the best partner.</p> : null}
        </div>
      </section>
      ) : null}

      {section === "mine" && ownEnabled ? (
        <>
          <SellerRedxStores />
          <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><Package size={17} className="text-brand-600" /> Delivery partners · ডেলিভারি পার্টনার</h2>
              <button type="button" onClick={() => setAddingPartner((v) => !v)} className="h-9 rounded-[4px] bg-brand-600 px-4 text-[11px] font-extrabold uppercase text-white">
                {addingPartner ? "Close" : "Add my rider / local courier"}
              </button>
            </div>
            <p className="mt-1 text-[12px] text-[#535766]">Platform couriers book automatically. Your own rider/local courier can be assigned by hand from a shipment detail page, then marked picked / delivered / COD collected.</p>
            {addingPartner ? <OwnPartnerForm onDone={async () => { setAddingPartner(false); await load(); }} /> : null}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {partners.filter((p) => p.mine || !p.provider).map((p) => (
                <article key={p.id} className="rounded-[4px] border border-[#EAEAEC] p-3">
                  <p className="text-[13px] font-extrabold text-[#282C3F]">
                    {p.name}
                    <span className="ml-1 rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#535766]">{p.mine ? "Mine" : p.kind === "BUILTIN" ? p.provider : "Platform manual"}</span>
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${p.enabled ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{p.enabled ? "Enabled" : "Disabled"}</span>
                  </p>
                  <p className="mt-1 text-[11.5px] text-[#535766]">
                    {(p.coverageZones ?? []).map(statusLabel).join(", ")}{p.phone ? ` · ${p.phone}` : ""}
                    {p.baseRateInsidePaisa ? ` · Inside ${taka(p.baseRateInsidePaisa)}` : ""}{p.baseRateOutsidePaisa ? ` · Outside ${taka(p.baseRateOutsidePaisa)}` : ""}
                  </p>
                  {p.mine ? (
                    <span className="mt-2 flex gap-2">
                      <button type="button" className="text-[11px] font-extrabold uppercase text-brand-700"
                        onClick={() => void (async () => { await apiJson(`/api/seller/delivery/partners/${p.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !p.enabled }) }); await load(); })()}>
                        {p.enabled ? "Disable" : "Enable"}
                      </button>
                      <button type="button" className="text-[11px] font-extrabold uppercase text-rose-700"
                        onClick={() => void (async () => {
                          const { res, payload } = await apiJson(`/api/seller/delivery/partners/${p.id}`, { method: "DELETE" });
                          toast(payload.message ?? "Deleted", res.ok ? "success" : "error"); await load();
                        })()}>Delete</button>
                    </span>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        </>
      ) : section === "anan" && ownEnabled === false ? (
        <section className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-4 sm:p-5">
          <h2 className="text-[14px] font-extrabold text-[#282C3F]">Platform delivery only · শুধু প্ল্যাটফর্ম ডেলিভারি</h2>
          <p className="mt-1 text-[12.5px] leading-5 text-[#535766]">
            ANAN Admin has switched off seller own delivery integration. Your parcels are booked with ANAN platform partners;
            shipment status, tracking and finance above stay fully visible. Saved courier accounts, RedX stores and partners are preserved.
          </p>
        </section>
      ) : null}
    </div>
  );
}

function OwnPartnerForm({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [zones, setZones] = useState<string[]>(["INSIDE_DHAKA"]);
  const [inside, setInside] = useState("");
  const [outside, setOutside] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const toggle = (z: string) => setZones((cur) => cur.includes(z) ? cur.filter((x) => x !== z) : [...cur, z]);
  const submit = async () => {
    const next: FieldErrors = {};
    if (name.trim().length < 2) next.name = "Give the rider/courier a name. / নাম দিন।";
    if (!/^01[3-9]\d{8}$/.test(phone.trim())) next.phone = "Enter a valid mobile, e.g. 01XXXXXXXXX.";
    if (!zones.length) next.coverageZones = "Pick at least one zone.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const { res, payload } = await apiJson("/api/seller/delivery/partners", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(), phone: phone.trim(), coverageZones: zones,
        baseRateInsidePaisa: inside ? toPaisa(inside) : null,
        baseRateOutsidePaisa: outside ? toPaisa(outside) : null,
      }),
    });
    if (!res.ok) { setErrors(errorsFromPayload(payload)); return; }
    toast(payload.message ?? "Partner added");
    await onDone();
  };
  return (
    <div className="mt-4 grid gap-3 rounded-[4px] bg-[#FAFAFB] p-4 sm:grid-cols-2">
      <label className={labelClass}>Rider / local courier name
        <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(errors.name)} className={fieldClass(Boolean(errors.name))} placeholder="e.g. Rahim — Mirpur rider" />
        <FieldError message={errors.name} />
      </label>
      <label className={labelClass}>Phone
        <input value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={Boolean(errors.phone)} className={fieldClass(Boolean(errors.phone))} placeholder="01XXXXXXXXX" />
        <FieldError message={errors.phone} />
      </label>
      <div>
        <span className={labelClass}>Coverage zones</span>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {["INSIDE_DHAKA", "OUTSIDE_DHAKA", "ALL_BANGLADESH"].map((z) => (
            <button key={z} type="button" onClick={() => toggle(z)} aria-pressed={zones.includes(z)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${zones.includes(z) ? "border-brand-600 bg-brand-50 text-brand-700" : "border-[#EAEAEC] text-[#535766]"}`}>{statusLabel(z)}</button>
          ))}
        </div>
        <FieldError message={errors.coverageZones} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>Inside rate (৳)<input value={inside} onChange={(e) => setInside(e.target.value)} inputMode="decimal" className={fieldClass()} /></label>
        <label className={labelClass}>Outside rate (৳)<input value={outside} onChange={(e) => setOutside(e.target.value)} inputMode="decimal" className={fieldClass()} /></label>
      </div>
      <div className="sm:col-span-2">
        <button type="button" onClick={() => void submit()} className="h-10 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold uppercase text-white">Add partner</button>
      </div>
    </div>
  );
}

/** Seller RedX pickup stores: create from ANAN with area picker. */
export function SellerRedxStores() {
  const [stores, setStores] = useState<any[]>([]);
  const [accountType, setAccountType] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [areaQuery, setAreaQuery] = useState("");
  const [areas, setAreas] = useState<any[]>([]);
  const [area, setArea] = useState<any>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { payload } = await apiJson("/api/seller/delivery/redx/pickup-stores");
    setStores(payload.stores ?? []);
    setAccountType(payload.accountType ?? null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const searchAreas = async () => {
    const q = areaQuery.trim();
    if (!q) { setErrors((e) => ({ ...e, areaId: "Type a district name or postcode, then search. / জেলা বা পোস্টকোড লিখে খুঁজুন।" })); return; }
    const param = /^\d+$/.test(q) ? `postCode=${encodeURIComponent(q)}` : `districtName=${encodeURIComponent(q)}`;
    const { res, payload } = await apiJson(`/api/seller/delivery/redx/areas?${param}`);
    if (!res.ok) { toast(payload.message ?? "RedX area search failed", "error"); return; }
    setAreas(payload.areas ?? []);
    if (!(payload.areas ?? []).length) setErrors((e) => ({ ...e, areaId: "No RedX area found. Try the district name in English or the postcode." }));
  };

  const create = async () => {
    const next: FieldErrors = {};
    if (name.trim().length < 2) next.name = "Give the pickup store a name.";
    if (!/^01[3-9]\d{8}$/.test(phone.trim())) next.phone = "Enter a valid mobile, e.g. 01XXXXXXXXX.";
    if (address.trim().length < 8) next.address = "Write the full pickup address (house/road/area).";
    if (!area) next.areaId = "Search and pick the RedX area for this store.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    const { res, payload } = await apiJson("/api/seller/delivery/redx/pickup-stores", {
      method: "POST",
      body: JSON.stringify({ name: name.trim(), phone: phone.trim(), address: address.trim(), areaId: area.id, areaName: area.name, setDefault: stores.length === 0 }),
    });
    setBusy(false);
    if (!res.ok) { setErrors(errorsFromPayload(payload)); toast(payload.message ?? "Could not create store", "error"); return; }
    toast(payload.message ?? "RedX pickup store created");
    setName(""); setPhone(""); setAddress(""); setArea(null); setAreas([]);
    await load();
  };

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><MapPin size={17} className="text-brand-600" /> RedX pickup stores · RedX পিকআপ স্টোর</h2>
      <p className="mt-1 text-[12px] leading-5 text-[#535766]">
        Create a RedX pickup store from ANAN. It is created on {accountType === "SELLER" ? <b>your RedX account</b> : accountType === "PLATFORM" ? <b>the ANAN platform RedX account</b> : "your RedX account if connected, otherwise the ANAN platform account"}.
        Your default store is sent as <span className="font-mono">pickup_store_id</span> on every RedX booking.
      </p>
      {stores.length ? (
        <ul className="mt-3 divide-y divide-[#EAEAEC]">
          {stores.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
              <span>
                <b className="text-[#282C3F]">{s.name}</b> · RedX ID {s.redxStoreId} · {s.areaName ?? ""} · {s.phone}
                <span className="block text-[11px] text-[#5F636E]">{s.address} · {s.accountLabelEn} · {s.environment}</span>
              </span>
              {s.isDefault
                ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700">Default</span>
                : <button type="button" className="text-[11px] font-extrabold uppercase text-brand-700"
                    onClick={() => void (async () => {
                      const { payload } = await apiJson(`/api/seller/delivery/redx/pickup-stores/${s.id}/default`, { method: "POST", body: "{}" });
                      toast(payload.message ?? "Default store saved"); await load();
                    })()}>Set default</button>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-[12px] text-[#5F636E]">No RedX pickup store yet — create your first one below.</p>}

      <div className="mt-4 grid gap-3 rounded-[4px] bg-[#FAFAFB] p-4 sm:grid-cols-2">
        <label className={labelClass}>Store name / স্টোরের নাম
          <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(errors.name)} className={fieldClass(Boolean(errors.name))} placeholder="e.g. My Shop — Mirpur" />
          <FieldError message={errors.name} />
        </label>
        <label className={labelClass}>Phone / ফোন
          <input value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={Boolean(errors.phone)} className={fieldClass(Boolean(errors.phone))} placeholder="01XXXXXXXXX" />
          <FieldError message={errors.phone} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>Pickup address / পিকআপ ঠিকানা
          <input value={address} onChange={(e) => setAddress(e.target.value)} aria-invalid={Boolean(errors.address)} className={fieldClass(Boolean(errors.address))} placeholder="House, road, area" />
          <FieldError message={errors.address} />
        </label>
        <div className="sm:col-span-2">
          <span className={labelClass}>RedX area / RedX এলাকা</span>
          <div className="mt-1 flex gap-2">
            <input value={areaQuery} onChange={(e) => setAreaQuery(e.target.value)} aria-invalid={Boolean(errors.areaId)}
              className={fieldClass(Boolean(errors.areaId))} placeholder="District name or postcode, e.g. Dhaka or 1216" />
            <button type="button" onClick={() => void searchAreas()} className="h-10 shrink-0 rounded-[4px] border border-[#EAEAEC] bg-white px-4 text-[11px] font-extrabold uppercase">Search area</button>
          </div>
          <FieldError message={errors.areaId} />
          {area ? <p className="mt-1.5 text-[12px] font-bold text-emerald-700">Selected: {area.name} (area_id {area.id})</p> : null}
          {areas.length ? (
            <ul className="mt-2 max-h-44 divide-y divide-[#EAEAEC] overflow-auto rounded-[4px] border border-[#EAEAEC] bg-white">
              {areas.map((a) => (
                <li key={a.id}>
                  <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] hover:bg-[#FAFAFB]"
                    onClick={() => { setArea(a); setErrors((e) => ({ ...e, areaId: "" })); }}>
                    <span className="font-semibold text-[#282C3F]">{a.name}</span>
                    <span className="text-[11px] text-[#5F636E]">{a.districtName ?? a.divisionName ?? ""} {a.postCode ? `· ${a.postCode}` : ""} · ID {a.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="sm:col-span-2">
          <button type="button" disabled={busy} onClick={() => void create()} className="h-10 rounded-[4px] bg-brand-600 px-5 text-[12px] font-extrabold uppercase text-white disabled:opacity-50">
            {busy ? "Creating…" : "Create RedX pickup store"}
          </button>
        </div>
      </div>
    </section>
  );
}
