"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, Webhook } from "lucide-react";
import { toast } from "@/components/toast";

type WebhookEvent = {
  id: string; eventName: string | null; consignment: string | null; status: string | null;
  processed: boolean; processedAt: string | null; error: string | null; createdAt: string;
};
type Settlement = {
  id: string; sellerOrderId: string; accountType: string | null; shipmentStatus: string | null;
  trackingNumber: string | null; codStatus: string; expectedPaisa: string; collectedPaisa: string | null;
  remittedPaisa: string | null; remittedAt: string | null; createdAt: string;
};
type Remittance = {
  id: string; accountType: string; paymentReference: string; amountPaisa: string; paidAt: string; note: string | null; createdAt: string;
};

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";
const field = "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const label = "block text-[10.5px] font-bold text-[#5e526d]";

function taka(paisa: string | null) {
  if (paisa == null) return "—";
  return `৳${(Number(paisa) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}
function when(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function AdminPaperflyOperations() {
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [remittances, setRemittances] = useState<Remittance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ accountType: "CENTRAL", paymentReference: "", amountTaka: "", paidAt: "", note: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [webhooksRes, codRes] = await Promise.all([
        fetch("/api/admin/delivery/paperfly/webhooks", { cache: "no-store" }),
        fetch("/api/admin/delivery/paperfly/cod", { cache: "no-store" }),
      ]);
      if (webhooksRes.status === 401 || codRes.status === 401) { window.location.assign("/admin/login"); return; }
      if (!webhooksRes.ok || !codRes.ok) throw new Error("Unable to load Paperfly webhook or COD data.");
      const webhooksPayload = await webhooksRes.json().catch(() => ({}));
      const codPayload = await codRes.json().catch(() => ({}));
      setEvents(Array.isArray(webhooksPayload.events) ? webhooksPayload.events : []);
      setSettlements(Array.isArray(codPayload.settlements) ? codPayload.settlements : []);
      setRemittances(Array.isArray(codPayload.remittances) ? codPayload.remittances : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load Paperfly operations data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submitRemittance(event: React.FormEvent) {
    event.preventDefault();
    const amount = Number(form.amountTaka);
    if (!Number.isFinite(amount) || amount <= 0) { toast("Enter a positive amount.", "error"); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/admin/delivery/paperfly/cod/remittances", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accountType: form.accountType,
          paymentReference: form.paymentReference.trim(),
          amountPaisa: String(Math.round(amount * 100)),
          paidAt: form.paidAt,
          note: form.note.trim(),
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error((payload as { message?: string } | null)?.message ?? "Unable to record remittance.");
      toast((payload as { message?: string } | null)?.message ?? "Remittance recorded.");
      setForm({ accountType: "CENTRAL", paymentReference: "", amountTaka: "", paidAt: "", note: "" });
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Unable to record remittance.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? <p className="rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
      <section className={card} aria-labelledby="pf-webhooks-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="pf-webhooks-title" className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]">
            <Webhook size={16} className="text-brand-600" aria-hidden /> Paperfly webhook inbox
          </h2>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#5e526d] disabled:opacity-50">
            {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Refresh
          </button>
        </div>
        <p className="mt-1 text-[12px] text-[#535766]">Recent Paperfly events. The saved body is sanitized: no customer name, phone or address is kept.</p>
        {events.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-[12px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-[.08em] text-[#5e526d]">
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Consignment</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Processed</th>
                  <th className="py-2">When</th>
                </tr>
              </thead>
              <tbody>
                {events.map((item) => (
                  <tr key={item.id} className="border-t border-[#EAEAEC]">
                    <td className="py-2 pr-3 font-bold text-[#282C3F]">{item.eventName ?? "—"}</td>
                    <td className="py-2 pr-3 text-[11px]">{item.consignment ?? "—"}</td>
                    <td className="py-2 pr-3 text-[11px]">{item.status ?? "—"}</td>
                    <td className="py-2 pr-3 text-[11px]">
                      <span className={item.processed ? "text-emerald-700" : "text-amber-800"}>{item.processed ? "yes" : "pending"}</span>
                      {item.error ? <span className="block text-[10.5px] text-rose-700">{item.error}</span> : null}
                    </td>
                    <td className="py-2 text-[11px] text-[#535766]">{when(item.processedAt ?? item.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-6 text-center text-[12px] text-[#535766]">No Paperfly webhook stored yet.</p>
        )}
      </section>

      <section className={card} aria-labelledby="pf-cod-title">
        <h2 id="pf-cod-title" className="text-[15px] font-extrabold text-[#282C3F]">Paperfly COD and remittances</h2>
        <p className="mt-1 text-[12px] text-[#535766]">COD rows split by account type (SELLER or CENTRAL). Delivered never means paid. Record a payout only with a real Paperfly payment reference; a duplicate reference is refused.</p>
        <form onSubmit={(event) => void submitRemittance(event)} className="mt-3 grid gap-3 rounded-[4px] border border-[#EAEAEC] p-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className={label}>
            Account type
            <select className={field} value={form.accountType} onChange={(e) => setForm((v) => ({ ...v, accountType: e.target.value }))}>
              <option value="CENTRAL">CENTRAL</option>
              <option value="SELLER">SELLER</option>
            </select>
          </label>
          <label className={label}>
            Payment reference
            <input className={field} required maxLength={120} value={form.paymentReference} onChange={(e) => setForm((v) => ({ ...v, paymentReference: e.target.value }))} />
          </label>
          <label className={label}>
            Amount (Taka)
            <input className={field} required inputMode="decimal" value={form.amountTaka} onChange={(e) => setForm((v) => ({ ...v, amountTaka: e.target.value }))} />
          </label>
          <label className={label}>
            Paid on
            <input className={field} required type="date" value={form.paidAt} onChange={(e) => setForm((v) => ({ ...v, paidAt: e.target.value }))} />
          </label>
          <label className={label}>
            Note
            <input className={field} maxLength={300} value={form.note} onChange={(e) => setForm((v) => ({ ...v, note: e.target.value }))} />
          </label>
          <div className="sm:col-span-2 lg:col-span-5">
            <button type="submit" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">
              {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Record remittance
            </button>
          </div>
        </form>
        {settlements.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[12px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-[.08em] text-[#5e526d]">
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3">Shipment</th>
                  <th className="py-2 pr-3">COD status</th>
                  <th className="py-2 pr-3">Expected</th>
                  <th className="py-2 pr-3">Collected</th>
                  <th className="py-2">Remitted</th>
                </tr>
              </thead>
              <tbody>
                {settlements.map((row) => (
                  <tr key={row.id} className="border-t border-[#EAEAEC]">
                    <td className="py-2 pr-3 text-[11px]">{row.trackingNumber ?? row.sellerOrderId.slice(-8)}</td>
                    <td className="py-2 pr-3 text-[11px]">{row.accountType ?? "—"}</td>
                    <td className="py-2 pr-3 text-[11px]">{row.shipmentStatus ?? "—"}</td>
                    <td className="py-2 pr-3 text-[11px] font-bold">{row.codStatus}</td>
                    <td className="py-2 pr-3 text-[11px]">{taka(row.expectedPaisa)}</td>
                    <td className="py-2 pr-3 text-[11px]">{taka(row.collectedPaisa)}</td>
                    <td className="py-2 text-[11px]">{taka(row.remittedPaisa)}{row.remittedAt ? ` · ${when(row.remittedAt)}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-6 text-center text-[12px] text-[#535766]">No Paperfly COD row yet.</p>
        )}
        {remittances.length ? (
          <div className="mt-4">
            <h3 className="text-[12px] font-extrabold text-[#282C3F]">Recorded remittances</h3>
            <ul className="mt-2 divide-y divide-[#EAEAEC] text-[11.5px]">
              {remittances.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="font-bold text-[#282C3F]">{row.paymentReference}</span>
                  <span className="text-[#535766]">{row.accountType} · {taka(row.amountPaisa)} · {when(row.paidAt)}</span>
                  {row.note ? <span className="w-full text-[10.5px] text-[#8E99A5]">{row.note}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
