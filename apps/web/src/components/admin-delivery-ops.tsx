"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { AlertTriangle, Bike, LoaderCircle, Package, RefreshCw, Truck, Wallet } from "lucide-react";
import { formatTaka } from "@/lib/format";

const field = "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";
const money = (v: string | null | undefined) => (v ? formatTaka(v) : "—");
const label = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase());

type Rider = { id: string; name: string; phone: string; vehicleType: string; vehicleNumber: string | null; coverageArea: string | null; status: string; isActive: boolean; assignmentCount?: number };
type SellerCourierAccount = { id: string; sellerId: string; storeName: string; provider: string; label: string; isActive: boolean; isDefault: boolean; connectionStatus: string; lastTestedAt: string | null; lastTestError: string | null; hasCredentials: boolean; updatedAt: string };
type SellerCouriersData = { accounts: SellerCourierAccount[]; shipmentStats: Array<{ provider: string; status: string; count: number }> };
type CodSettlement = { id: string; sellerOrderId: string; storeName: string | null; status: string; expectedAmountPaisa: string; collectedAmountPaisa: string | null; remittedAmountPaisa: string | null; sellerPayablePaisa: string | null; commissionPaisa: string | null; adjustmentPaisa: string; discrepancyNote: string | null; settledAt: string | null };
type ExceptionsData = { failedShipments: Array<{ id: string; sellerOrderId: string; storeName: string; courierName: string; trackingNumber: string; failureReason: string | null; failedAttemptCount: number }>; returnShipments: Array<{ id: string; returnRequestId: string; sellerOrderId: string; status: string; courierName: string | null; trackingNumber: string | null }>; failedRiderDeliveries?: Array<{ id: string; sellerOrderId: string; storeName: string; riderName: string; riderPhone: string; failureReason: string | null; attemptNumber: number }>; disputedCodReturns?: Array<{ id: string; sellerOrderId: string; storeName: string; discrepancyNote: string | null }> };

type Report = {
  totals: Record<string, string | number>;
  bySource: Array<{ source: string; count: number; amountPaisa: string; sellerSharePaisa: string; platformSharePaisa: string }>;
  byFunding: Array<{ funding: string; count: number; amountPaisa: string; sellerSharePaisa: string; platformSharePaisa: string }>;
  bySeller: Array<{ sellerId: string; storeName: string; count: number; amountPaisa: string }>;
  byMode: Array<{ mode: string; count: number }>;
  byReversalReason: Array<{ reason: string; count: number; reversalPaisa: string }>;
  shipmentStatuses: Array<{ status: string; count: number }>;
  deliveredSellerOrders: number;
};

export function AdminDeliveryOps() {
  const [tab, setTab] = useState<"finance" | "riders" | "sellerCouriers" | "cod" | "exceptions">("finance");
  const [codRows, setCodRows] = useState<CodSettlement[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionsData | null>(null);
  const [codBusy, setCodBusy] = useState("");
  const [remitAmounts, setRemitAmounts] = useState<Record<string, string>>({});
  const [sellerCouriers, setSellerCouriers] = useState<SellerCouriersData | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [riders, setRiders] = useState<Rider[]>([]);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [detailId, setDetailId] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
    const [riderName, setRiderName] = useState("");
  const [riderPhone, setRiderPhone] = useState("");
  const [riderVehicle, setRiderVehicle] = useState("");
  const [riderVehicleNo, setRiderVehicleNo] = useState("");
  const [assignRiderId, setAssignRiderId] = useState("");
  const [overrideStatus, setOverrideStatus] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  const loadReport = useCallback(async () => {
    const res = await fetch("/api/admin/delivery/finance-report", { cache: "no-store" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load finance report.");
    setReport(payload.report);
  }, []);
  const loadSellerCouriers = useCallback(async () => {
    const res = await fetch("/api/admin/delivery/seller-couriers", { cache: "no-store" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load seller couriers.");
    setSellerCouriers(payload as SellerCouriersData);
  }, []);
  const loadRiders = useCallback(async () => {
    const res = await fetch("/api/admin/delivery/riders", { cache: "no-store" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load riders.");
    setRiders((payload.riders ?? []) as Rider[]);
  }, []);

  const loadCod = useCallback(async () => {
    const res = await fetch("/api/admin/delivery/cod-settlements", { cache: "no-store" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load COD settlements.");
    setCodRows((payload.settlements ?? []) as CodSettlement[]);
  }, []);
  const loadExceptions = useCallback(async () => {
    const res = await fetch("/api/admin/delivery/exceptions", { cache: "no-store" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load delivery exceptions.");
    setExceptions(payload as ExceptionsData);
  }, []);

  useEffect(() => {
    void (async () => {
      try { await Promise.all([loadReport(), loadRiders(), loadSellerCouriers(), loadCod(), loadExceptions()]); }
      catch (e) { setError(e instanceof Error ? e.message : "Unable to load delivery operations."); }
    })();
  }, [loadReport, loadRiders, loadSellerCouriers, loadCod, loadExceptions]);

  async function reconcileCod(id: string, action: string) {
    setCodBusy(id); setError(""); try {
      const body: Record<string, string> = { action };
      const remit = remitAmounts[id]?.trim();
      if (action === "MARK_REMITTED" && remit) body.remittedAmountPaisa = remit;
      const res = await fetch(`/api/admin/delivery/cod-settlements/${id}/reconcile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "COD update failed.");
      toast(payload.message || "COD updated.");
      await loadCod();
    } catch (e) { setError(e instanceof Error ? e.message : "COD update failed."); }
    finally { setCodBusy(""); }
  }

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key); setError(""); try { await fn(); }
    catch (e) { setError(e instanceof Error ? e.message : "Action failed."); }
    finally { setBusy(""); }
  }

  async function createRider() {
    await act("create-rider", async () => {
      const res = await fetch("/api/admin/delivery/riders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: riderName, phone: riderPhone, vehicleType: riderVehicle || undefined, vehicleNumber: riderVehicleNo || undefined }) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Rider was not created.");
      toast(payload.message || "Rider added.");
      setRiderName(""); setRiderPhone(""); setRiderVehicle(""); setRiderVehicleNo("");
      await loadRiders();
    });
  }

  async function patchRider(rider: Rider, patch: Record<string, unknown>) {
    await act(`rider-${rider.id}`, async () => {
      const res = await fetch(`/api/admin/delivery/riders/${rider.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Rider was not updated.");
      toast("Rider updated.");
      await loadRiders();
    });
  }

  async function loadDetail(id: string) {
    const target = id.trim() || detailId.trim();
    if (!target) { setError("Enter or choose a seller order ID to view its shipment detail."); return; }
    await act("detail", async () => {
      const res = await fetch(`/api/admin/delivery/shipments/detail?sellerOrderId=${encodeURIComponent(target)}`, { cache: "no-store" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Shipment not found.");
      setDetail(payload.shipment);
      setDetailId(target);
    });
  }

  async function overrideShipment() {
    const shipment = detail as { sellerOrderId?: string } | null;
    if (!shipment?.sellerOrderId) { setError("Open a shipment before overriding its status."); return; }
    if (!overrideStatus) { setError("Choose the corrected shipment status."); return; }
    if (overrideReason.trim().length < 5) { setError("Write a reason (at least 5 characters) for the override."); return; }
    await act("override", async () => {
      const res = await fetch("/api/admin/delivery/shipments/override", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sellerOrderId: shipment.sellerOrderId, status: overrideStatus, reason: overrideReason.trim() }) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Shipment status was not overridden.");
      toast(payload.message || "Shipment status overridden.");
      setOverrideReason("");
      await loadDetail(shipment.sellerOrderId ?? "");
    });
  }

  async function assignRider() {
    const shipment = detail as { sellerOrderId?: string } | null;
    if (!shipment?.sellerOrderId || !assignRiderId) { setError("Choose a rider first."); return; }
    await act("assign", async () => {
      const res = await fetch("/api/admin/delivery/shipments/assign", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sellerOrderId: shipment.sellerOrderId, riderId: assignRiderId }) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Rider was not assigned.");
      toast(payload.message || "Rider assigned.");
      await loadDetail(shipment.sellerOrderId ?? "");
      await loadRiders();
    });
  }

  const t = report?.totals ?? {};
  const shipment = detail as Record<string, any> | null;

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#282C3F]"><Wallet size={17} className="text-brand-600" /> Delivery finance &amp; rider network</h2>
          <p className="mt-1 text-[12px] text-[#535766]">Subsidy totals by source, funding and store; net amount after refund reversals. Add riders, then assign an own-rider to any shipment.</p>
        </div>
        <div className="flex gap-1.5">
          {([["finance", "Finance report"], ["cod", "COD settlement"], ["exceptions", "Exceptions"], ["riders", "Riders"], ["sellerCouriers", "Seller couriers"]] as const).map(([key, text]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${tab === key ? "bg-brand-600 text-white" : "bg-[#F5F5F6] text-[#5e526d]"}`}>{text}</button>
          ))}
          <button type="button" onClick={() => void act("refresh", async () => { await Promise.all([loadReport(), loadRiders(), loadSellerCouriers(), loadCod(), loadExceptions()]); toast("Refreshed."); })} disabled={!!busy} className="inline-flex h-8 items-center gap-1 rounded-full border border-[#EAEAEC] px-3 text-[12px] font-semibold text-[#5e526d] disabled:opacity-50"><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      

      {tab === "finance" && (
        <div className="mt-5 space-y-5">
          {!report && !error && <p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading finance report…</p>}
          {report && (<>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {([
                ["Total subsidy given", money(String(t.subsidyPaisa ?? "0")), `${t.subsidyCount ?? 0} shipments`],
                ["Platform share (gross)", money(String(t.platformSharePaisa ?? "0")), "ANAN paid"],
                ["Seller share (gross)", money(String(t.sellerSharePaisa ?? "0")), "Seller paid"],
                ["Net subsidy after refunds", money(String(t.netSubsidyPaisa ?? "0")), `Reversed ${money(String(t.reversalPaisa ?? "0"))} · ${t.reversalCount ?? 0} refunds`],
                ["This month subsidy", money(String(t.thisMonthSubsidyPaisa ?? "0")), `${t.thisMonthSubsidyCount ?? 0} shipments`],
                ["Base delivery fees waived from", money(String(t.baseFeePaisa ?? "0")), "Before subsidy"],
                ["Delivered seller orders", String(report.deliveredSellerOrders), "All time"],
                ["Rider COD collected", money(String(t.codCollectedPaisa ?? "0")), `${t.codCollectionCount ?? 0} cash deliveries`],
                ["Shipments by mode", report.byMode.map((m) => `${label(m.mode)}: ${m.count}`).join(" · ") || "—", "Own rider vs courier"],
              ] as const).map(([title, value, sub]) => (
                <div key={title} className="rounded-xl border border-[#EAEAEC] bg-[#fbf8fe] p-4">
                  <p className="text-[11px] font-bold text-[#535766]">{title}</p>
                  <p className="mt-1 text-[17px] font-extrabold text-[#282C3F]">{value}</p>
                  <p className="text-[11px] text-[#535766]">{sub}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="overflow-x-auto rounded-xl border border-[#EAEAEC] p-4">
                <h3 className="text-[12px] font-bold text-[#282C3F]">By subsidy source</h3>
                <table className="mt-2 w-full text-left text-[12px]"><thead><tr className="text-[#535766]"><th className="py-1 pr-2">Source</th><th className="pr-2">Count</th><th className="pr-2">Amount</th><th>Seller / Platform</th></tr></thead><tbody>
                  {report.bySource.map((r) => <tr key={r.source} className="border-t border-[#f3eef9]"><td className="py-1.5 pr-2 font-semibold">{label(r.source)}</td><td className="pr-2">{r.count}</td><td className="pr-2">{money(r.amountPaisa)}</td><td>{money(r.sellerSharePaisa)} / {money(r.platformSharePaisa)}</td></tr>)}
                  {!report.bySource.length && <tr><td colSpan={4} className="py-2 text-[#535766]">No subsidies yet.</td></tr>}
                </tbody></table>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#EAEAEC] p-4">
                <h3 className="text-[12px] font-bold text-[#282C3F]">By funding</h3>
                <table className="mt-2 w-full text-left text-[12px]"><thead><tr className="text-[#535766]"><th className="py-1 pr-2">Funding</th><th className="pr-2">Count</th><th className="pr-2">Amount</th><th>Seller / Platform</th></tr></thead><tbody>
                  {report.byFunding.map((r) => <tr key={r.funding} className="border-t border-[#f3eef9]"><td className="py-1.5 pr-2 font-semibold">{label(r.funding)}</td><td className="pr-2">{r.count}</td><td className="pr-2">{money(r.amountPaisa)}</td><td>{money(r.sellerSharePaisa)} / {money(r.platformSharePaisa)}</td></tr>)}
                  {!report.byFunding.length && <tr><td colSpan={4} className="py-2 text-[#535766]">No subsidies yet.</td></tr>}
                </tbody></table>
                <h3 className="mt-4 text-[12px] font-bold text-[#282C3F]">Top stores by subsidy</h3>
                <div className="mt-1 space-y-1 text-[12px]">{report.bySeller.slice(0, 8).map((r) => <p key={r.sellerId} className="flex justify-between border-t border-[#f3eef9] py-1"><span>{r.storeName}</span><span>{money(r.amountPaisa)} · {r.count}</span></p>)}{!report.bySeller.length && <p className="text-[#535766]">No store subsidies yet.</p>}</div>
                <h3 className="mt-4 text-[12px] font-bold text-[#282C3F]">Courier shipment statuses</h3>
                <p className="mt-1 text-[12px] text-[#5e526d]">{report.shipmentStatuses.map((s) => `${label(s.status)}: ${s.count}`).join(" · ") || "No courier shipments yet."}</p>
                <h3 className="mt-3 text-[12px] font-bold text-[#282C3F]">Reversals</h3>
                <p className="mt-1 text-[12px] text-[#5e526d]">{report.byReversalReason.map((r) => `${label(r.reason)}: ${money(r.reversalPaisa)} (${r.count})`).join(" · ") || "No reversals yet."}</p>
              </div>
            </div>
          </>)}

          <div className="rounded-xl border border-[#EAEAEC] p-4">
            <h3 className="flex items-center gap-2 text-[13px] font-bold text-[#282C3F]"><Package size={15} className="text-brand-600" /> Multi-vendor shipment detail</h3>
            <p className="mt-1 text-[12px] text-[#535766]">Paste a seller-order ID (from the Shipments tab) to see that store’s parcel only — items, courier or rider, fees, subsidy and every sibling shipment on the same buyer order.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input value={detailId} onChange={(e) => setDetailId(e.target.value)} placeholder="Seller order ID" className="h-10 min-w-[260px] flex-1 rounded-lg border border-[#EAEAEC] px-3 text-[12.5px] outline-none focus:border-brand-400" />
              <button type="button" disabled={busy === "detail"} onClick={() => void loadDetail(detailId)} className="h-10 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50">{busy === "detail" ? "Loading…" : "View shipment"}</button>
            </div>
            {shipment && (
              <div className="mt-4 space-y-3 rounded-xl bg-[#fbf8fe] p-4 text-[12.5px] text-[#282C3F]">
                <div className="flex flex-wrap justify-between gap-2">
                  <p><b>{String(shipment.storeName ?? "")}</b> · {label(String(shipment.status ?? ""))} · {shipment.deliveryMode === "ANAN_OWN" ? "ANAN own rider" : "External courier"}</p>
                  <p className="text-[#535766]">Order {String(shipment.orderId ?? "")}</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  <p>Goods: <b>{money(shipment.subtotalPaisa)}</b></p>
                  <p>Base fee: <b>{money(shipment.baseFeePaisa)}</b></p>
                  <p>Subsidy: <b>{money(shipment.subsidyPaisa)}</b></p>
                  <p>Buyer pays delivery: <b>{money(shipment.deliveryFeePaisa)}</b></p>
                </div>
                <p className="text-[#5e526d]">{(shipment.items ?? []).map((i: any) => `${i.productNameEn} × ${i.quantity}`).join(", ") || "No items."}</p>
                {shipment.courier && <p>Courier: <b>{shipment.courier.courierName}</b> · {shipment.courier.trackingNumber} · {label(String(shipment.courier.status))}</p>}
                {(shipment.assignments ?? []).map((a: any) => <p key={a.id}>Rider: <b>{a.riderName}</b> ({a.riderPhone}) · {label(a.status)}</p>)}
                {(shipment.subsidies ?? []).map((s: any) => <p key={s.id}>Subsidy {label(s.source)}: {money(s.amountPaisa)} · {label(s.funding)} · Seller {money(s.sellerSharePaisa)} / Platform {money(s.platformSharePaisa)}</p>)}
                {(shipment.reversals ?? []).map((r: any) => <p key={r.id} className="text-rose-700">Reversed on refund: {money(r.reversalPaisa)} · Seller {money(r.sellerSharePaisa)} / Platform {money(r.platformSharePaisa)}</p>)}
                {(shipment.siblings ?? []).length > 1 && (
                  <div className="border-t border-[#EAEAEC] pt-3">
                    <p className="font-bold">All store parcels on this buyer order ({shipment.siblings.length})</p>
                    {shipment.siblings.map((s: any) => (
                      <p key={s.sellerOrderId} className="mt-1 flex flex-wrap justify-between gap-2 text-[#5e526d]">
                        <span>{s.storeName} · {label(s.status)} · {s.deliveryMode === "ANAN_OWN" ? "Own rider" : "Courier"}{s.rider ? ` · Rider ${s.rider.name}` : ""}{s.courier ? ` · ${s.courier.courierName} ${s.courier.trackingNumber}` : ""}</span>
                        <button type="button" onClick={() => void loadDetail(s.sellerOrderId)} className="font-bold text-brand-700 underline">Open</button>
                      </p>
                    ))}
                  </div>
                )}
                <div className="border-t border-[#EAEAEC] pt-3">
                  <p className="text-[12px] font-bold text-[#282C3F]">Admin status override</p>
                  <p className="mt-1 text-[11.5px] text-[#535766]">For a wrong or stuck parcel only. The reason is stored in the order timeline and the audit log. This never settles COD.</p>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className={labelClass}>Corrected status
                      <select value={overrideStatus} onChange={(e) => setOverrideStatus(e.target.value)} className={field}>
                        <option value="">Choose status…</option>
                        {["LABEL_CREATED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED", "RETURNED"].map((s) => <option key={s} value={s}>{label(s)}</option>)}
                      </select>
                    </label>
                    <label className={`${labelClass} min-w-[220px] flex-1`}>Reason
                      <input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} maxLength={500} placeholder="Why is this correction needed?" className={field} />
                    </label>
                    <button type="button" disabled={busy === "override" || !overrideStatus || overrideReason.trim().length < 5} onClick={() => void overrideShipment()} className="inline-flex h-10 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-4 text-[12px] font-bold text-amber-800 disabled:opacity-50"><AlertTriangle size={14} /> {busy === "override" ? "Overriding…" : "Override status"}</button>
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-2 border-t border-[#EAEAEC] pt-3">
                  <label className={labelClass}>Assign own rider
                    <select value={assignRiderId} onChange={(e) => setAssignRiderId(e.target.value)} className={field}>
                      <option value="">Choose a rider…</option>
                      {riders.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.id}>{r.name} · {r.phone} · {label(r.status)}</option>)}
                    </select>
                  </label>
                  <button type="button" disabled={busy === "assign" || !assignRiderId} onClick={() => void assignRider()} className="inline-flex h-10 items-center gap-1 rounded-lg bg-[#282C3F] px-4 text-[12px] font-bold text-white disabled:opacity-50"><Bike size={14} /> {busy === "assign" ? "Assigning…" : "Assign rider"}</button>
                  <span className="text-[11px] text-[#535766]">The rider sees this job in the rider dashboard and updates pickup → delivered there.</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}


      {tab === "cod" && (
        <div className="mt-5 space-y-4">
          <p className="text-[12px] text-[#535766]">Cash on delivery, one record per parcel. A parcel being delivered never settles the cash by itself: mark it collected, then note the remitted amount, and settle only when the amounts match. Every step is written to the audit log.</p>
          {codRows.map((c) => (
            <div key={c.id} className="rounded-xl border border-[#EAEAEC] px-4 py-3 text-[12.5px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[#282C3F]">{c.storeName ?? "Store"} · order {c.sellerOrderId.slice(-8)} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === "SETTLED" ? "bg-emerald-100 text-emerald-700" : c.status === "DISPUTED" || c.status === "RECONCILIATION_REQUIRED" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>{label(c.status)}</span></p>
                <p className="text-[#5e526d]">Expected {money(c.expectedAmountPaisa)} · Collected {money(c.collectedAmountPaisa ?? null)} · Remitted {money(c.remittedAmountPaisa ?? null)}{c.sellerPayablePaisa ? ` · Seller gets ${money(c.sellerPayablePaisa)} (commission ${money(c.commissionPaisa ?? null)})` : ""}</p>
              </div>
              {c.discrepancyNote && <p className="mt-1 text-[11.5px] text-rose-600">{c.discrepancyNote}</p>}
              {c.status === "SETTLED" && <div className="mt-2"><button type="button" disabled={codBusy === c.id} onClick={() => void reconcileCod(c.id, "FLAG_RETURN")} className="h-8 rounded-lg border border-rose-200 bg-white px-3 text-[11.5px] font-bold text-rose-700 disabled:opacity-50">Flag return (refund offset)</button></div>}
              {c.status === "DISPUTED" && <div className="mt-2"><button type="button" disabled={codBusy === c.id} onClick={() => void reconcileCod(c.id, "RESOLVE")} className="h-8 rounded-lg border border-emerald-300 bg-white px-3 text-[11.5px] font-bold text-emerald-700 disabled:opacity-50">Resolve</button></div>}
              {c.status !== "SETTLED" && c.status !== "NOT_APPLICABLE" && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {c.status === "EXPECTED" && <button type="button" disabled={codBusy === c.id} onClick={() => void reconcileCod(c.id, "MARK_COLLECTED")} className="h-8 rounded-lg bg-[#282C3F] px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Mark collected</button>}
                  {(c.status === "COLLECTED" || c.status === "REMITTANCE_PENDING" || c.status === "RECONCILIATION_REQUIRED") && (
                    <>
                      <input value={remitAmounts[c.id] ?? ""} onChange={(e) => setRemitAmounts((cur) => ({ ...cur, [c.id]: e.target.value.replace(/[^0-9]/g, "") }))} placeholder="Remitted paisa" inputMode="numeric" className="h-8 w-[130px] rounded-lg border border-[#EAEAEC] px-2 text-[12px] outline-none focus:border-brand-400" />
                      <button type="button" disabled={codBusy === c.id} onClick={() => void reconcileCod(c.id, "MARK_REMITTED")} className="h-8 rounded-lg bg-[#282C3F] px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Mark remitted</button>
                    </>
                  )}
                  {c.status === "REMITTED" && <button type="button" disabled={codBusy === c.id} onClick={() => void reconcileCod(c.id, "SETTLE")} className="h-8 rounded-lg bg-emerald-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">Settle seller</button>}
                  <button type="button" disabled={codBusy === c.id} onClick={() => void reconcileCod(c.id, "FLAG_DISPUTE")} className="h-8 rounded-lg border border-rose-200 bg-white px-3 text-[11.5px] font-bold text-rose-700 disabled:opacity-50">Flag dispute</button>
                </div>
              )}
            </div>
          ))}
          {!codRows.length && <p className="text-[12.5px] text-[#535766]">No COD records yet.</p>}
        </div>
      )}

      {tab === "exceptions" && (
        <div className="mt-5 space-y-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[#282C3F]"><AlertTriangle size={14} className="text-rose-600" /> Failed deliveries</h3>
            <div className="mt-2 space-y-2">
              {(exceptions?.failedShipments ?? []).map((s) => (
                <p key={s.id} className="rounded-xl border border-rose-100 bg-rose-50/60 px-4 py-2.5 text-[12.5px] text-[#282C3F]"><b>{s.storeName}</b> · {s.courierName} · {s.trackingNumber} · {s.failureReason ? label(s.failureReason) : "no reason yet"} · {s.failedAttemptCount} attempt{s.failedAttemptCount === 1 ? "" : "s"}</p>
              ))}
              {exceptions && !exceptions.failedShipments.length && <p className="text-[12.5px] text-[#535766]">No failed courier deliveries.</p>}
            </div>
          </div>
          <div>
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[#282C3F]"><AlertTriangle size={14} className="text-amber-600" /> ANAN rider failed deliveries</h3>
            <div className="mt-2 space-y-2">
              {(exceptions?.failedRiderDeliveries ?? []).map((a) => (
                <p key={a.id} className="rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-2.5 text-[12.5px] text-[#282C3F]"><b>{a.storeName}</b> · Rider {a.riderName} ({a.riderPhone}) · attempt {a.attemptNumber} · {a.failureReason ?? "no reason yet"} · order {a.sellerOrderId.slice(-8)}</p>
              ))}
              {exceptions && !exceptions.failedRiderDeliveries?.length && <p className="text-[12.5px] text-[#535766]">No ANAN rider failures.</p>}
            </div>
          </div>
          <div>
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[#282C3F]"><AlertTriangle size={14} className="text-rose-600" /> COD returns on hold</h3>
            <div className="mt-2 space-y-2">
              {(exceptions?.disputedCodReturns ?? []).map((c) => (
                <p key={c.id} className="rounded-xl border border-rose-100 bg-rose-50/60 px-4 py-2.5 text-[12.5px] text-[#282C3F]"><b>{c.storeName}</b> · order {c.sellerOrderId.slice(-8)} · {c.discrepancyNote ?? "Disputed"}</p>
              ))}
              {exceptions && !exceptions.disputedCodReturns?.length && <p className="text-[12.5px] text-[#535766]">No COD returns on hold.</p>}
            </div>
          </div>
          <div>
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[#282C3F]"><Package size={14} className="text-brand-600" /> Return parcels</h3>
            <div className="mt-2 space-y-2">
              {(exceptions?.returnShipments ?? []).map((r) => (
                <p key={r.id} className="rounded-xl border border-[#EAEAEC] px-4 py-2.5 text-[12.5px] text-[#282C3F]">{r.courierName ?? "Return parcel"}{r.trackingNumber ? ` · ${r.trackingNumber}` : ""} · <span className="font-bold">{label(r.status)}</span> · order {r.sellerOrderId.slice(-8)}</p>
              ))}
              {exceptions && !exceptions.returnShipments.length && <p className="text-[12.5px] text-[#535766]">No return parcels yet.</p>}
            </div>
          </div>
        </div>
      )}

      {tab === "sellerCouriers" && (
        <div className="mt-5 space-y-5">
          <p className="text-[12px] text-[#535766]">Each store books with its own courier account. You see connection status and shipment counts only — a seller&apos;s API keys are never shown here.</p>
          {!sellerCouriers && !error && <p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading seller couriers…</p>}
          {sellerCouriers && (
            <>
              <div className="overflow-x-auto rounded-xl border border-[#EAEAEC]">
                <table className="w-full text-left text-[12.5px]">
                  <thead><tr className="border-b border-[#f3eef9] text-[#535766]">
                    <th className="px-4 py-2.5">Store</th><th className="px-4 py-2.5">Courier</th><th className="px-4 py-2.5">Connection</th><th className="px-4 py-2.5">Last test</th><th className="px-4 py-2.5">Keys saved</th>
                  </tr></thead>
                  <tbody>
                    {sellerCouriers.accounts.map((a) => (
                      <tr key={a.id} className="border-b border-[#fbf8fe]">
                        <td className="px-4 py-2.5 font-semibold text-[#282C3F]">{a.storeName}{a.isDefault ? <span className="ml-1 rounded-full bg-brand-50 px-1.5 py-0.5 text-[9px] font-bold text-brand-700">DEFAULT</span> : null}</td>
                        <td className="px-4 py-2.5">{a.label || a.provider}</td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${a.connectionStatus === "CONNECTED" && a.isActive ? "bg-emerald-100 text-emerald-700" : a.connectionStatus === "FAILED" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>{a.isActive ? label(a.connectionStatus) : "Inactive"}</span>
                          {a.lastTestError && <p className="mt-1 max-w-[260px] text-[11px] text-rose-600">{a.lastTestError}</p>}
                        </td>
                        <td className="px-4 py-2.5">{a.lastTestedAt ? new Date(a.lastTestedAt).toLocaleString("en-BD") : "Never"}</td>
                        <td className="px-4 py-2.5">{a.hasCredentials ? "Yes" : "No"}</td>
                      </tr>
                    ))}
                    {!sellerCouriers.accounts.length && <tr><td colSpan={5} className="px-4 py-3 text-[#535766]">No seller has connected a courier account yet.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="rounded-xl border border-[#EAEAEC] p-4">
                <h3 className="flex items-center gap-2 text-[12px] font-bold text-[#282C3F]"><Truck size={14} className="text-brand-600" /> Booked shipments by courier and status</h3>
                <p className="mt-1 text-[12px] text-[#5e526d]">{sellerCouriers.shipmentStats.map((s) => `${s.provider} · ${label(s.status)}: ${s.count}`).join(" · ") || "No courier bookings yet."}</p>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "riders" && (
        <div className="mt-5 space-y-4">
          <div className="grid gap-3 rounded-xl border border-[#EAEAEC] bg-[#fbf8fe] p-4 md:grid-cols-4">
            <label className={labelClass}>Rider name<input value={riderName} onChange={(e) => setRiderName(e.target.value)} className={field} placeholder="Md. Rahim" /></label>
            <label className={labelClass}>Mobile (01…) <input value={riderPhone} onChange={(e) => setRiderPhone(e.target.value)} className={field} inputMode="tel" placeholder="01700000010" /></label>
            <label className={labelClass}>Vehicle type<input value={riderVehicle} onChange={(e) => setRiderVehicle(e.target.value)} className={field} placeholder="Motorbike / Bicycle / Van" /></label>
            <label className={labelClass}>Vehicle number<input value={riderVehicleNo} onChange={(e) => setRiderVehicleNo(e.target.value)} className={field} placeholder="Dhaka-Metro-1234" /></label>
          </div>
          <button type="button" disabled={busy === "create-rider"} onClick={() => void createRider()} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-[12.5px] font-bold text-white disabled:opacity-50"><Bike size={15} /> {busy === "create-rider" ? "Adding…" : "Add rider"}</button>
          <div className="space-y-2">
            {riders.map((rider) => (
              <div key={rider.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EAEAEC] px-4 py-3">
                <div>
                  <p className="text-[13px] font-bold text-[#282C3F]">{rider.name} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${rider.isActive && rider.status === "AVAILABLE" ? "bg-emerald-100 text-emerald-700" : "bg-[#F5F5F6] text-[#535766]"}`}>{rider.isActive ? label(rider.status) : "Inactive"}</span></p>
                  <p className="text-[11.5px] text-[#535766]">{rider.phone} · {rider.vehicleType}{rider.vehicleNumber ? ` · ${rider.vehicleNumber}` : ""}{rider.coverageArea ? ` · ${rider.coverageArea}` : ""} · {rider.assignmentCount ?? 0} jobs</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <select aria-label={`Status for ${rider.name}`} value={rider.status} disabled={busy === `rider-${rider.id}`} onChange={(e) => void patchRider(rider, { status: e.target.value })} className="h-9 rounded-lg border border-[#EAEAEC] px-2 text-[12px] font-semibold text-[#5e526d]">
                    <option value="AVAILABLE">Available</option><option value="ON_DELIVERY">On delivery</option><option value="OFF_DUTY">Off duty</option><option value="SUSPENDED">Suspended</option>
                  </select>
                  <button type="button" disabled={busy === `rider-${rider.id}`} onClick={() => void patchRider(rider, { isActive: !rider.isActive })} className="h-9 rounded-lg border border-[#EAEAEC] px-3 text-[12px] font-bold text-[#5e526d] disabled:opacity-50">{rider.isActive ? "Deactivate" : "Activate"}</button>
                </div>
              </div>
            ))}
            {!riders.length && <p className="text-sm text-[#535766]">No riders yet. Add the demo rider with phone 01700000003, or create your first rider above — then sign in from the rider login page with Demo rider.</p>}
          </div>
          <p className="flex items-center gap-1.5 text-[12px] text-[#535766]"><Truck size={13} /> Riders sign in at <b>/rider/login</b> (Demo rider button) and update each job: Picked up → Out for delivery → Delivered, or Failed with a reason. Delivered updates seller settlement exactly like a courier delivery.</p>
        </div>
      )}
    </section>
  );
}
