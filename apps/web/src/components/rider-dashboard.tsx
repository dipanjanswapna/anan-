"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bike, CheckCircle2, LoaderCircle, MapPin, PackageCheck, Phone, PhoneCall, RefreshCw, XCircle } from "lucide-react";
import { formatTaka } from "@/lib/format";

const money = (v: string | null | undefined) => (v ? formatTaka(v) : "—");
const label = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c: string) => c.toUpperCase());
const ACTIVE = ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"];

type Assignment = {
  id: string; status: string; note: string | null;
  pickedUpAt: string | null; outForDeliveryAt: string | null; deliveredAt: string | null; failedAt: string | null; failureReason: string | null;
  codCollectedPaisa: string | null; deliveryProofNote: string | null; attemptNumber: number;
  sellerOrder: {
    id: string; status: string; storeName: string; pickupAddress: string | null; subtotalPaisa: string; deliveryFeePaisa: string;
    items: Array<{ productNameEn: string; productNameBn: string | null; quantity: number }>;
    orderId: string; totalPaisa: string; paymentMethod: string;
    customer: { name: string | null; phone: string } | null;
    address: Record<string, string> | null;
  };
};

export function RiderDashboard() {
  const [rider, setRider] = useState<Record<string, unknown> | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [stats, setStats] = useState<{ active: number; delivered: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [failureReason, setFailureReason] = useState<Record<string, string>>({});
  const [codTaka, setCodTaka] = useState<Record<string, string>>({});
  const [proofNote, setProofNote] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/rider/dashboard", { cache: "no-store" });
    if (res.status === 401) { window.location.assign("/rider/login?next=/rider/dashboard"); return; }
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.message || "Unable to load rider dashboard.");
    setRider(payload.rider ?? null);
    setAssignments((payload.assignments ?? []) as Assignment[]);
    setStats(payload.stats ?? null);
  }, []);

  useEffect(() => {
    void (async () => {
      try { await load(); }
      catch (e) { setError(e instanceof Error ? e.message : "Unable to load rider dashboard."); }
      finally { setLoading(false); }
    })();
  }, [load]);

  async function updateStatus(assignment: Assignment, status: "PICKED_UP" | "OUT_FOR_DELIVERY" | "DELIVERED" | "FAILED") {
    const reason = (failureReason[assignment.id] ?? "").trim();
    if (status === "FAILED" && !reason) { setError("Write why the delivery failed (for example: customer not reachable)."); return; }
    const codRaw = (codTaka[assignment.id] ?? "").trim();
    const codPaisa = codRaw ? String(Math.round(Number(codRaw.replace(/[^0-9.]/g, "")) * 100)) : undefined;
    if (codRaw && (!codPaisa || codPaisa === "NaN")) { setError("Enter the COD amount in taka, for example 1200."); return; }
    const proof = (proofNote[assignment.id] ?? "").trim();
    setBusy(assignment.id); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/rider/assignments/${assignment.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, failureReason: reason || undefined, codCollectedPaisa: codPaisa, deliveryProofNote: proof || undefined }) });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Status was not updated.");
      setNotice(`Delivery updated to ${label(status)}.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Status was not updated."); }
    finally { setBusy(""); }
  }

  if (loading) return <p className="flex items-center justify-center gap-2 py-20 text-sm text-[#535766]"><LoaderCircle size={16} className="animate-spin" /> Loading rider dashboard…</p>;

  if (error && !rider) return (
    <section className="container-shell max-w-3xl py-12">
      <p role="alert" className="text-sm text-rose-700">{error}</p>
      <Link href="/rider/login" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-brand-700"><Bike size={16} /> Go to rider sign-in</Link>
    </section>
  );

  const activeJobs = assignments.filter((a) => ACTIVE.includes(a.status));
  const finishedJobs = assignments.filter((a) => !ACTIVE.includes(a.status));

  const renderJob = (a: Assignment) => {
    const so = a.sellerOrder;
    const addr = so.address ?? {};
    const isBusy = busy === a.id;
    return (
      <article key={a.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-extrabold text-[#282C3F]"><PackageCheck size={17} className="text-brand-600" /> {so.storeName}</h3>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${a.status === "DELIVERED" ? "bg-emerald-100 text-emerald-700" : a.status === "FAILED" || a.status === "CANCELLED" ? "bg-rose-100 text-rose-700" : "bg-brand-50 text-brand-700"}`}>{label(a.status)}</span>
        </div>
        <p className="mt-2 text-sm text-[#535766]">Order {so.orderId} · Attempt {a.attemptNumber}</p>
        {so.pickupAddress && <p className="mt-1 flex items-start gap-1.5 text-sm text-[#535766]"><MapPin size={15} className="mt-0.5 shrink-0" /> Pickup: {so.pickupAddress} <a className="font-bold text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(so.pickupAddress)}`}>Navigate</a></p>}
        <div className="mt-2 space-y-1">{so.items.map((i, idx) => <p key={idx} className="text-sm text-[#535766]">{i.productNameEn}{i.productNameBn ? ` · ${i.productNameBn}` : ""} × {i.quantity}</p>)}</div>
        <div className="mt-3 grid gap-1 text-[12.5px] text-[#535766] sm:grid-cols-2">
          <p>Goods {money(so.subtotalPaisa)} · Delivery {money(so.deliveryFeePaisa)} · Order total {money(so.totalPaisa)}</p>
          <p>Payment: {label(so.paymentMethod)}</p>
        </div>
        {so.customer?.phone && (
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-bold text-[#282C3F]">{so.customer.name || "Customer"}</span>
            <a href={`tel:${so.customer.phone}`} className="inline-flex items-center gap-1 font-bold text-brand-700"><Phone size={13} /> {so.customer.phone}</a>
          </p>
        )}
        <p className="mt-2 flex items-start gap-1.5 text-sm text-[#535766]"><MapPin size={15} className="mt-0.5 shrink-0" /> {[addr.addressLine, addr.area, addr.upazila, addr.district, addr.division, addr.postalCode].filter(Boolean).join(", ") || "Address on the shipment."} {([addr.addressLine, addr.area, addr.upazila, addr.district, addr.division, addr.postalCode].filter(Boolean).join(", ")) && <a className="shrink-0 font-bold text-brand-700 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([addr.addressLine, addr.area, addr.upazila, addr.district, addr.division, addr.postalCode].filter(Boolean).join(", "))}`}>Navigate</a>}</p>
        {so.paymentMethod === "CASH_ON_DELIVERY" && <p className="mt-1 text-sm font-semibold text-[#b45309]">Cash on delivery: collect {money(so.totalPaisa)} from the customer.</p>}
        {a.codCollectedPaisa && <p className="mt-1 text-sm text-emerald-700">COD collected: {money(a.codCollectedPaisa)}</p>}
        {a.deliveryProofNote && <p className="mt-1 text-sm text-[#535766]">Proof: {a.deliveryProofNote}</p>}
        {a.failureReason && <p className="mt-2 text-sm text-rose-700">Failed: {a.failureReason}</p>}
        {ACTIVE.includes(a.status) && (
          <div className="mt-4 space-y-2 border-t border-[#EAEAEC] pt-4">
            <div className="flex flex-wrap gap-2">
              <input value={codTaka[a.id] ?? ""} onChange={(e) => setCodTaka((v) => ({ ...v, [a.id]: e.target.value }))} placeholder="COD collected (৳, optional)" inputMode="decimal" className="h-10 min-w-[180px] flex-1 rounded-lg border border-[#EAEAEC] px-3 text-sm outline-none focus:border-rose-300" />
              <input value={proofNote[a.id] ?? ""} onChange={(e) => setProofNote((v) => ({ ...v, [a.id]: e.target.value }))} placeholder="Delivery proof note (e.g. handed to customer)" className="h-10 min-w-[220px] flex-1 rounded-lg border border-[#EAEAEC] px-3 text-sm outline-none focus:border-rose-300" />
            </div>
            <div className="flex flex-wrap gap-2">
              {a.status === "ASSIGNED" && <button disabled={isBusy} onClick={() => void updateStatus(a, "PICKED_UP")} className="rounded-lg bg-brand-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{isBusy ? "Updating…" : "Parcel picked up"}</button>}
              {(a.status === "ASSIGNED" || a.status === "PICKED_UP") && <button disabled={isBusy} onClick={() => void updateStatus(a, "OUT_FOR_DELIVERY")} className="rounded-lg bg-[#282C3F] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">Out for delivery</button>}
              <button disabled={isBusy} onClick={() => void updateStatus(a, "DELIVERED")} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><CheckCircle2 size={14} /> Delivered</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input value={failureReason[a.id] ?? ""} onChange={(e) => setFailureReason((v) => ({ ...v, [a.id]: e.target.value }))} placeholder="Reason if delivery fails…" className="h-10 min-w-[220px] flex-1 rounded-lg border border-[#EAEAEC] px-3 text-sm outline-none focus:border-rose-300" />
              <button disabled={isBusy} onClick={() => void updateStatus(a, "FAILED")} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-rose-300 px-4 text-xs font-bold text-rose-700 disabled:opacity-50"><XCircle size={14} /> Delivery failed</button>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <section className="container-shell max-w-4xl py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-brand-600">ANAN rider</p>
          <h1 className="mt-2 text-2xl font-extrabold text-[#282C3F]">My deliveries</h1>
          <p className="mt-1 text-sm text-[#535766]">{String(rider?.name ?? "Rider")}{rider?.vehicleNumber ? ` · ${String(rider.vehicleNumber)}` : ""}{rider?.coverageArea ? ` · ${String(rider.coverageArea)}` : ""}</p>
        </div>
        <button onClick={() => void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed."))} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#EAEAEC] bg-white px-4 text-xs font-bold text-[#282C3F]"><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}

      <div className="mt-6 grid grid-cols-3 gap-3">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 text-center"><p className="text-2xl font-extrabold text-[#282C3F]">{stats?.active ?? activeJobs.length}</p><p className="text-xs font-bold text-[#535766]">Active jobs</p></div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 text-center"><p className="text-2xl font-extrabold text-emerald-700">{stats?.delivered ?? finishedJobs.filter((a) => a.status === "DELIVERED").length}</p><p className="text-xs font-bold text-[#535766]">Delivered</p></div>
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 text-center"><p className="text-2xl font-extrabold text-[#282C3F]">{stats?.total ?? assignments.length}</p><p className="text-xs font-bold text-[#535766]">Total jobs</p></div>
      </div>

      <h2 className="mt-8 text-base font-extrabold text-[#282C3F]">Active deliveries</h2>
      <div className="mt-3 space-y-4">
        {activeJobs.length ? activeJobs.map(renderJob) : <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white p-6 text-sm text-[#535766]">No active delivery right now. When Admin assigns a shipment to you, it appears here.</p>}
      </div>

      <h2 className="mt-8 text-base font-extrabold text-[#282C3F]">Finished deliveries</h2>
      <div className="mt-3 space-y-4">
        {finishedJobs.length ? finishedJobs.map(renderJob) : <p className="text-sm text-[#535766]">No finished jobs yet.</p>}
      </div>

      <p className="mt-8 flex items-center gap-1.5 text-xs text-[#94969F]"><PhoneCall size={13} /> Call the customer from the number above before you start. Mark Delivered only after the parcel is handed over.</p>
    </section>
  );
}
