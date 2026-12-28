"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Printer, RefreshCw, Truck } from "lucide-react";
import { toast } from "@/components/toast";
import {
  FieldError, MoneyBreakdown, apiJson, errorsFromPayload, fieldClass, labelClass, statusLabel, taka, toPaisa, type FieldErrors, type Money,
} from "@/components/delivery-system-shared";

export function ShipmentDetail({ scope, sellerOrderId }: { scope: "admin" | "seller"; sellerOrderId: string }) {
  const base = `/api/${scope}/delivery/shipments/${sellerOrderId}`;
  const [detail, setDetail] = useState<any>(null);
  const [partners, setPartners] = useState<any[]>([]);
  const [partnerId, setPartnerId] = useState("");
  const [markStatus, setMarkStatus] = useState("PICKED_UP");
  const [codCollected, setCodCollected] = useState("");
  const [overrideAction, setOverrideAction] = useState("REBOOK");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState("");
  const [redxTrack, setRedxTrack] = useState<any>(null);

  const load = useCallback(async () => {
    const url = scope === "admin" ? `${base}/full` : base;
    const [d, p] = await Promise.all([apiJson(url), apiJson(`/api/${scope}/delivery/partners`)]);
    if (d.res.status === 401) { window.location.assign(scope === "admin" ? "/admin/login" : "/seller/login"); return; }
    setDetail(d.payload.detail ?? null);
    setPartners((p.payload.partners ?? []).filter((x: any) => x.enabled));
  }, [base, scope]);
  useEffect(() => { void load(); }, [load]);

  if (!detail) return <p className="p-6 text-sm text-[#535766]">Loading shipment…</p>;
  const shipment = detail.shipment;
  const manualPartners = partners.filter((p) => p.kind === "CUSTOM" || p.kind === "MANUAL" || !p.provider);

  const act = async (key: string, url: string, body: Record<string, unknown>) => {
    setBusy(key); setErrors({});
    const { res, payload } = await apiJson(url, { method: "POST", body: JSON.stringify(body) });
    setBusy("");
    if (!res.ok) { setErrors(errorsFromPayload(payload)); toast(payload.message ?? "Action failed", "error"); return false; }
    toast(payload.message ?? "Done");
    await load();
    return true;
  };

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Shipment · চালান</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <Truck size={22} className="text-brand-600" />
            {shipment?.trackingNumber ?? "Not booked yet"}
          </h1>
          <p className="mt-1 text-[12px] text-[#535766]">
            {detail.storeName} · Order {String(detail.orderId).slice(-8).toUpperCase()} · {statusLabel(detail.status)}
            {shipment ? ` · ${shipment.manualPartnerName ?? shipment.courierName} · ${statusLabel(shipment.status)}` : ""}
            {shipment?.autoBookingStatus ? ` · Auto-booking ${statusLabel(shipment.autoBookingStatus)}` : ""}
          </p>
          {shipment?.lastAutoBookingError ? <p className="mt-1 text-[12px] font-semibold text-rose-600">{shipment.lastAutoBookingError}</p> : null}
        </div>
        <div className="flex gap-2">
          <Link href={`/${scope}/delivery/shipments/${sellerOrderId}/label`}
            className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 text-[11px] font-extrabold uppercase text-white">
            <Printer size={14} /> Print label
          </Link>
          {scope === "seller" && !shipment?.trackingNumber ? (
            <button type="button" disabled={busy === "auto"} className="h-10 rounded-[4px] border border-[#EAEAEC] bg-white px-4 text-[11px] font-extrabold uppercase disabled:opacity-50"
              onClick={() => void act("auto", `${base}/auto-book`, {})}>Auto-book now</button>
          ) : null}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
          <h2 className="text-[14px] font-extrabold text-[#282C3F]">Parcel &amp; customer</h2>
          <dl className="mt-3 space-y-1.5 text-[12.5px]">
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Customer</dt><dd className="font-bold text-[#282C3F]">{detail.customer?.name ?? "—"} · {detail.customer?.phone ?? ""}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Address</dt><dd className="text-right font-semibold text-[#282C3F]">{detail.customer?.address ?? "—"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Payment</dt><dd className="font-bold">{detail.paymentMethod === "CASH_ON_DELIVERY" ? "Cash on delivery" : "Prepaid"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#535766]">Packed</dt><dd className="font-bold">{detail.parcelReady ? "Yes" : "Not yet"}</dd></div>
            {detail.cod ? <div className="flex justify-between gap-3"><dt className="text-[#535766]">COD</dt><dd className="font-bold">{statusLabel(detail.cod.status)} · expected {taka(detail.cod.expectedPaisa)}{detail.cod.collectedPaisa ? ` · collected ${taka(detail.cod.collectedPaisa)}` : ""}</dd></div> : null}
          </dl>
          <ul className="mt-3 divide-y divide-[#F5F5F6]">
            {(detail.items ?? []).map((item: any, i: number) => (
              <li key={i} className="flex justify-between py-2 text-[12.5px]">
                <span className="font-semibold text-[#282C3F]">{item.name} × {item.quantity}</span>
                <span className="font-bold">{taka(item.lineTotalPaisa)}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-4 text-[12px] font-extrabold uppercase tracking-wide text-brand-600">Timeline</h3>
          <ol className="mt-2 space-y-2">
            {(detail.timeline ?? []).map((event: any, i: number) => (
              <li key={i} className="flex gap-3 text-[12px]">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-600" />
                <span>
                  <b className="text-[#282C3F]">{statusLabel(event.status)}</b>
                  <span className="text-[#5F636E]"> · {new Date(event.createdAt).toLocaleString("en-BD")} · {event.source}</span>
                  {event.description ? <span className="block text-[#535766]">{event.description}</span> : null}
                </span>
              </li>
            ))}
            {!(detail.timeline ?? []).length ? <li className="text-[12px] text-[#535766]">No tracking events yet.</li> : null}
          </ol>
          {shipment?.provider === "REDX" && shipment?.trackingNumber ? (
            <div className="mt-4">
              <button type="button" disabled={busy === "redx"} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11px] font-extrabold uppercase disabled:opacity-50"
                onClick={() => void (async () => {
                  setBusy("redx");
                  const { res, payload } = await apiJson(`${base}/redx-track`);
                  setBusy("");
                  if (!res.ok) { toast(payload.message ?? "RedX tracking failed", "error"); return; }
                  setRedxTrack(payload);
                  await load();
                })()}>
                <RefreshCw size={13} /> Refresh RedX tracking
              </button>
              {redxTrack?.latest ? (
                <p className="mt-2 text-[12px] text-[#535766]">
                  <b className="text-[#282C3F]">{redxTrack.latest.messageEn}</b>
                  {redxTrack.latest.messageBn ? <span className="block">{redxTrack.latest.messageBn}</span> : null}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <div className="space-y-5">
          <MoneyBreakdown money={detail.money as Money} />
          <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
            <h2 className="text-[14px] font-extrabold text-[#282C3F]">Manual partner &amp; status</h2>
            <p className="mt-1 text-[12px] text-[#535766]">Assign your own rider/local courier, then mark picked up / delivered / COD collected. Delivered runs the same finance effects as a courier webhook.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Manual partner
                <select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} aria-invalid={Boolean(errors.partnerId)} className={fieldClass(Boolean(errors.partnerId))}>
                  <option value="">Choose partner…</option>
                  {manualPartners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.phone ? ` · ${p.phone}` : ""}</option>)}
                </select>
                <FieldError message={errors.partnerId} />
              </label>
              <div className="flex items-end">
                <button type="button" disabled={busy === "assign"} className="h-10 rounded-[4px] bg-brand-600 px-4 text-[11px] font-extrabold uppercase text-white disabled:opacity-50"
                  onClick={() => {
                    if (!partnerId) { setErrors({ partnerId: "Choose a manual partner first." }); return; }
                    void act("assign", `${base}/assign-manual`, { partnerId });
                  }}>Assign partner</button>
              </div>
              <label className={labelClass}>Mark status
                <select value={markStatus} onChange={(e) => setMarkStatus(e.target.value)} className={fieldClass()}>
                  <option value="PICKED_UP">Picked up</option>
                  <option value="IN_TRANSIT">In transit</option>
                  <option value="OUT_FOR_DELIVERY">Out for delivery</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="RETURNED">Returned</option>
                  <option value="FAILED">Failed attempt</option>
                </select>
              </label>
              <label className={labelClass}>COD collected (৳, when delivered)
                <input value={codCollected} onChange={(e) => setCodCollected(e.target.value)} inputMode="decimal"
                  aria-invalid={Boolean(errors.codCollectedPaisa)} className={fieldClass(Boolean(errors.codCollectedPaisa))} placeholder="Exact cash taken" />
                <FieldError message={errors.codCollectedPaisa} />
              </label>
            </div>
            <button type="button" disabled={busy === "mark"} className="mt-3 h-10 rounded-[4px] border border-[#EAEAEC] px-4 text-[11px] font-extrabold uppercase disabled:opacity-50"
              onClick={() => void act("mark", `${base}/mark`, {
                status: markStatus,
                codCollectedPaisa: codCollected.trim() ? toPaisa(codCollected) : undefined,
              })}>Save status</button>
          </section>

          <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
            <h2 className="text-[14px] font-extrabold text-[#282C3F]">Manual override</h2>
            <p className="mt-1 text-[12px] text-[#535766]">Rebook, change partner or cancel. A reason is required and written to the audit log.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Action
                <select value={overrideAction} onChange={(e) => setOverrideAction(e.target.value)} className={fieldClass()}>
                  <option value="REBOOK">Rebook (auto-book again)</option>
                  <option value="CHANGE_PARTNER">Change partner + rebook</option>
                  <option value="CANCEL">Cancel booking</option>
                </select>
              </label>
              <label className={labelClass}>Reason (required)
                <input value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={Boolean(errors.reason)}
                  className={fieldClass(Boolean(errors.reason))} placeholder="e.g. Courier lost the parcel" />
                <FieldError message={errors.reason} />
              </label>
            </div>
            <button type="button" disabled={busy === "override"} className="mt-3 h-10 rounded-[4px] bg-[#282C3F] px-4 text-[11px] font-extrabold uppercase text-white disabled:opacity-50"
              onClick={() => {
                if (reason.trim().length < 3) { setErrors({ reason: "Write the reason — it goes to the audit log." }); return; }
                void act("override", `${base}/override-rebook`, { action: overrideAction, reason: reason.trim() });
              }}>Apply override</button>
          </section>
        </div>
      </div>
    </div>
  );
}

export function ShipmentLabel({ scope, sellerOrderId }: { scope: "admin" | "seller"; sellerOrderId: string }) {
  const [label, setLabel] = useState<any>(null);
  useEffect(() => {
    void (async () => {
      const { res, payload } = await apiJson(`/api/${scope}/delivery/shipments/${sellerOrderId}/label`);
      if (res.status === 401) { window.location.assign(scope === "admin" ? "/admin/login" : "/seller/login"); return; }
      setLabel(payload.label ?? null);
    })();
  }, [scope, sellerOrderId]);
  if (!label) return <p className="p-6 text-sm text-[#535766]">Loading label…</p>;
  return (
    <div className="p-4 sm:p-6">
      <div className="mb-4 flex gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 text-[11px] font-extrabold uppercase text-white">
          <Printer size={14} /> Print label
        </button>
        <Link href={`/${scope}/delivery/shipments/${sellerOrderId}`} className="inline-flex h-10 items-center rounded-[4px] border border-[#EAEAEC] bg-white px-4 text-[11px] font-extrabold uppercase">Back to shipment</Link>
      </div>
      <article className="mx-auto max-w-md rounded-[4px] border-2 border-[#282C3F] bg-white p-5 text-[#282C3F]">
        <header className="flex items-start justify-between border-b-2 border-dashed border-[#D4D5D9] pb-3">
          <div>
            <p className="text-xl font-black tracking-tight">ANAN</p>
            <p className="text-[11px] font-bold text-[#535766]">{label.storeName}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-extrabold uppercase text-[#5F636E]">{label.partnerName}</p>
            <p className="font-mono text-[15px] font-black">{label.trackingNumber}</p>
          </div>
        </header>
        <div className="border-b border-dashed border-[#D4D5D9] py-3">
          <p className="text-[10px] font-extrabold uppercase text-[#5F636E]">Deliver to / প্রাপক</p>
          <p className="text-[16px] font-extrabold">{label.customerName}</p>
          <p className="text-[13px] font-bold">{label.customerPhone}</p>
          <p className="mt-1 text-[13px] leading-5">{label.customerAddress}</p>
          {label.destinationDistrict ? <p className="text-[12px] font-bold">{label.destinationDistrict}</p> : null}
        </div>
        <ul className="border-b border-dashed border-[#D4D5D9] py-3 text-[12.5px]">
          {(label.items ?? []).map((item: any, i: number) => (
            <li key={i} className="flex justify-between py-0.5"><span>{item.name} × {item.quantity}</span><span className="font-bold">{taka(item.lineTotalPaisa)}</span></li>
          ))}
        </ul>
        <div className="flex items-end justify-between pt-3">
          <div className="text-[12px]">
            <p>Product {taka(label.productPaisa)} · Delivery {taka(label.deliveryFeePaisa)}</p>
            <p className="text-[10px] text-[#5F636E]">Order {String(label.orderId).slice(-8).toUpperCase()} · {new Date(label.printedAt).toLocaleString("en-BD")}</p>
          </div>
          <div className={`rounded-[4px] px-3 py-2 text-center ${label.isCod ? "bg-[#282C3F] text-white" : "bg-emerald-600 text-white"}`}>
            <p className="text-[9px] font-extrabold uppercase">{label.isCod ? "Collect cash / টাকা তুলুন" : "Prepaid / পরিশোধিত"}</p>
            <p className="text-[18px] font-black leading-5">{label.isCod ? taka(label.collectPaisa) : taka("0")}</p>
          </div>
        </div>
      </article>
    </div>
  );
}
