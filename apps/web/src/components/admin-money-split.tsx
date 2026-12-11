"use client";

import { useEffect, useState } from "react";
import { BadgePercent, Banknote, CircleAlert, LoaderCircle, Store, Truck, Users } from "lucide-react";
import { formatTaka, prettyStatus } from "@/lib/format";
import { toast } from "@/components/toast";

type Row = {
  sellerOrderId: string; orderId: string; storeName: string; deliveredAt: string;
  paymentMethod: string; paymentStatus: string;
  customerPaidPaisa: string; sellerBasePaisa: string; commissionPaisa: string; commissionRateBps: number;
  sellerPayoutPaisa: string; sellerNetPaisa: string; refundsPaisa: string; adjustmentsPaisa: string;
  ledgerPosted: boolean;
  deliveryFeePaisa: string; platformDiscountPaisa: string;
  platformSubsidyPaisa: string; sellerDeliverySharePaisa: string;
  loyaltyPointsSpent: number; loyaltyDiscountPaisa: string;
  courierName: string | null; courierProvider: string | null; courierCostPaisa: string | null;
  courierCostSource: "manual" | "booking" | null;
  courierChanges: { at: string; oldPaisa: string | null; newPaisa: string | null; actorUserId: string }[];
  platformNetPaisa: string;
  proof: {
    posted: boolean; balanced: boolean; drifted: boolean;
    customerPaidPaisa: string; sellerPayoutPaisa: string; courierCostPaisa: string;
    ananEarnedPaisa: string; refundedPaisa: string; courierCostKnown: boolean;
    expected: { customerPaidPaisa: string; sellerPayoutPaisa: string; courierCostPaisa: string; refundedPaisa: string };
  } | null;
};
type Payload = {
  rows: Row[];
  totals: {
    orders: number; sellerOrders: number; customerPaidPaisa: string; sellerPayoutPaisa: string;
    sellerNetPaisa?: string; refundsPaisa?: string; adjustmentsPaisa?: string; missingLedgerOrders?: number;
    proofDrifted?: number; proofUnbalanced?: number; proofMissing?: number;
    commissionPaisa: string; courierCostPaisa: string; unknownCourierCosts: number;
    deliveryFeePaisa: string; platformDiscountPaisa: string; platformSubsidyPaisa: string; platformNetPaisa: string;
  };
  notes: string[];
};

const dhakaTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" });

export function AdminMoneySplit() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [courierInputs, setCourierInputs] = useState<Record<string, string>>({});
  const [savingCost, setSavingCost] = useState("");
  const [editingCost, setEditingCost] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/money-split", { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load the money split.");
      setData(payload as Payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the money split.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function saveCourierCost(sellerOrderId: string) {
    const raw = courierInputs[sellerOrderId] ?? "";
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) { setError("Enter the courier cost in taka."); return; }
    setSavingCost(sellerOrderId); setError("");
    try {
      const response = await fetch(`/api/admin/money-split/${sellerOrderId}/courier-cost`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courierCostPaisa: Math.round(value * 100) }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to save the courier cost.");
      toast(payload.message || "Courier cost saved");
      setEditingCost("");
      setCourierInputs((rows) => ({ ...rows, [sellerOrderId]: "" }));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the courier cost.");
    } finally { setSavingCost(""); }
  }

  if (loading && !data) {
    return <div className="flex items-center gap-2 p-10 text-sm text-[#8d809d]"><LoaderCircle size={18} className="animate-spin" /> Loading money split…</div>;
  }

  const totals = data?.totals;

  return (
    <div className="space-y-5">
      <section>
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">Finance operations</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#282C3F]">Money split</h1>
        <p className="mt-1 text-xs text-[#94969F]">
          Who gets what on each delivered order: the seller, ANAN and the delivery partner. All times are Dhaka.
        </p>
      </section>

      {error ? <div className="flex items-start gap-2 rounded-[4px] border border-red-200 bg-red-50 p-3 text-xs text-red-700"><CircleAlert size={15} className="mt-0.5 shrink-0" /> {error}</div> : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Customer paid", totals?.customerPaidPaisa ?? "0", `${totals?.orders ?? 0} orders`, Users],
          ["Sellers get", totals?.sellerPayoutPaisa ?? "0", totals?.refundsPaisa && totals.refundsPaisa !== "0" ? `Net ${formatTaka(totals.sellerNetPaisa ?? "0")} after refunds` : "After commission", Store],
          ["ANAN commission", totals?.commissionPaisa ?? "0", "Before costs", BadgePercent],
          ["Courier cost", totals?.courierCostPaisa ?? "0", totals?.unknownCourierCosts ? `${totals.unknownCourierCosts} unknown` : "Recorded bookings", Truck],
        ].map(([label, value, help, Icon]) => (
          <div key={String(label)} className="rounded-[10px] border border-[#EAEAEC] bg-white p-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#94969F]">{String(label)}</p>
              <Icon size={15} className="text-[#D4D5D9]" />
            </div>
            <p className="mt-1.5 text-xl font-extrabold text-[#282C3F]">{formatTaka(String(value))}</p>
            <p className="mt-0.5 text-[10px] text-[#94969F]">{String(help)}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Delivery fees paid", totals?.deliveryFeePaisa ?? "0", "By customers"],
          ["Platform-funded discount", totals?.platformDiscountPaisa ?? "0", "Campaigns and points"],
          ["Platform delivery subsidy", totals?.platformSubsidyPaisa ?? "0", "Free-delivery rules"],
          ["ANAN net", totals?.platformNetPaisa ?? "0", "Commission + fee − costs"],
        ].map(([label, value, help]) => (
          <div key={label} className="rounded-[10px] border border-[#e9e2f3] bg-white p-3">
            <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8d809d]">{label}</p>
            <p className="mt-1 text-base font-extrabold text-[#271b3b]">{formatTaka(value)}</p>
            <p className="text-[10px] text-[#a294b4]">{help}</p>
          </div>
        ))}
      </section>

      <section className="rounded-[10px] border border-[#EAEAEC] bg-white">
        <div className="border-b border-[#EAEAEC] p-4">
          <h2 className="text-sm font-extrabold text-[#282C3F]">Delivered seller orders</h2>
          <p className="mt-0.5 text-[11px] text-[#94969F]">Newest first. One row per seller; an order with two sellers has two rows.</p>
          <p className="mt-2 text-[11px] font-bold text-[#535766]">
            Payment proof: {(data?.rows ?? []).filter((row) => row.proof?.posted && !row.proof.drifted && row.proof.balanced).length} checked
            {totals?.proofDrifted ? ` · ${totals.proofDrifted} differ` : ""}
            {totals?.proofUnbalanced ? ` · ${totals.proofUnbalanced} not balancing` : ""}
            {totals?.proofMissing ? ` · ${totals.proofMissing} not posted yet` : ""}
          </p>
        </div>
        {!data?.rows.length ? (
          <p className="p-6 text-xs text-[#94969F]">No delivered seller order yet.</p>
        ) : (
          <div className="overflow-x-auto soft-scrollbar">
            <table className="w-full min-w-[1080px] text-left text-xs">
              <thead className="bg-[#FAFAFB] text-[10px] uppercase tracking-wider text-[#94969F]">
                <tr>
                  <th className="px-4 py-2 font-bold">Order / store</th>
                  <th className="px-4 py-2 font-bold">Customer paid</th>
                  <th className="px-4 py-2 font-bold">Seller gets</th>
                  <th className="px-4 py-2 font-bold">ANAN commission</th>
                  <th className="px-4 py-2 font-bold">Delivery fee</th>
                  <th className="px-4 py-2 font-bold">Courier gets</th>
                  <th className="px-4 py-2 font-bold">ANAN funded</th>
                  <th className="px-4 py-2 font-bold">ANAN net</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.sellerOrderId} className="border-t border-[#F4F2F6] align-top">
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-[#282C3F]">{row.storeName}</p>
                      <p className="text-[10px] text-[#94969F]">#{row.orderId.slice(-8)} · {dhakaTime(row.deliveredAt)}</p>
                      <p className="mt-0.5 text-[10px] text-[#94969F]">{prettyStatus(row.paymentMethod)} · {prettyStatus(row.paymentStatus)}</p>
                      {row.proof?.posted ? (
                        row.proof.drifted || !row.proof.balanced ? (
                          <p className="mt-0.5 text-[10px] font-bold text-rose-700">
                            Proof differs: customer {formatTaka(row.proof.expected.customerPaidPaisa)}, seller {formatTaka(row.proof.expected.sellerPayoutPaisa)}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[10px] font-bold text-[#03A685]">Proof checked</p>
                        )
                      ) : <p className="mt-0.5 text-[10px] text-amber-700">No proof posted</p>}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#282C3F]">{formatTaka(row.customerPaidPaisa)}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-[#282C3F]">{formatTaka(row.sellerNetPaisa)}</p>
                      {row.refundsPaisa !== "0" || row.adjustmentsPaisa !== "0" ? (
                        <p className="text-[10px] text-[#94969F]">
                          {formatTaka(row.sellerPayoutPaisa)} − refunds {formatTaka(row.refundsPaisa)}
                          {row.adjustmentsPaisa !== "0" ? ` + adj ${formatTaka(row.adjustmentsPaisa)}` : ""}
                        </p>
                      ) : null}
                      {row.sellerDeliverySharePaisa !== "0" ? <p className="text-[10px] text-[#94969F]">+ delivery share {formatTaka(row.sellerDeliverySharePaisa)}</p> : null}
                      {!row.ledgerPosted ? <p className="text-[10px] text-amber-700">Not in the ledger yet</p> : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-[#282C3F]">{formatTaka(row.commissionPaisa)}</p>
                      <p className="text-[10px] text-[#94969F]">{(row.commissionRateBps / 100).toFixed(2)}%</p>
                    </td>
                    <td className="px-4 py-2.5 text-[#535766]">{formatTaka(row.deliveryFeePaisa)}</td>
                    <td className="px-4 py-2.5">
                      {row.courierCostPaisa === null || editingCost === row.sellerOrderId ? (
                        <span className="flex items-center gap-1">
                          <input value={courierInputs[row.sellerOrderId] ?? ""} onChange={(event) => setCourierInputs((rows) => ({ ...rows, [row.sellerOrderId]: event.target.value }))} inputMode="decimal" aria-label="Courier cost in taka" placeholder="৳ cost" className="w-20 rounded-[4px] border border-[#EAEAEC] px-1.5 py-1 text-[10px]" />
                          <button type="button" onClick={() => void saveCourierCost(row.sellerOrderId)} disabled={savingCost === row.sellerOrderId} className="rounded-[4px] border border-[#EAEAEC] px-1.5 py-1 text-[10px] font-bold text-[#535766] hover:border-[#282C3F] disabled:opacity-60">
                            {savingCost === row.sellerOrderId ? "…" : "Save"}
                          </button>
                        </span>
                      ) : (
                        <p className="flex items-center gap-1.5 text-[#535766]">
                          {formatTaka(row.courierCostPaisa)}
                          <button type="button" onClick={() => setEditingCost(row.sellerOrderId)} className="rounded-[4px] border border-[#EAEAEC] px-1 py-0.5 text-[9px] font-bold text-[#535766] hover:border-[#282C3F]">Change</button>
                        </p>
                      )}
                      <p className="mt-0.5 text-[10px] text-[#94969F]">
                        {row.courierProvider ? prettyStatus(row.courierProvider) : row.courierName ?? "Manual"}
                        {row.courierCostSource === "manual" ? " · typed by Admin" : row.courierCostSource === "booking" ? " · from booking" : ""}
                      </p>
                      {row.courierChanges.length ? (
                        <details className="mt-0.5 text-[10px] text-[#94969F]">
                          <summary className="cursor-pointer font-bold">Edited {row.courierChanges.length}×</summary>
                          <ul className="mt-1 space-y-0.5">
                            {row.courierChanges.map((change) => (
                              <li key={`${change.at}-${change.newPaisa}`}>
                                {dhakaTime(change.at)}: {change.oldPaisa === null ? "set" : formatTaka(change.oldPaisa)} → {change.newPaisa === null ? "cleared" : formatTaka(change.newPaisa)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="text-[#535766]">{formatTaka(row.platformDiscountPaisa)}</p>
                      <p className="text-[10px] text-[#94969F]">{row.loyaltyPointsSpent ? `${row.loyaltyPointsSpent} points` : "No points"}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <p className={`font-bold ${BigInt(row.platformNetPaisa) < 0n ? "text-rose-700" : "text-[#03A685]"}`}>{formatTaka(row.platformNetPaisa)}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-[10px] border border-[#EAEAEC] bg-white p-4 text-[11px] leading-5 text-[#535766]">
        <p className="flex items-center gap-1.5 font-bold text-[#282C3F]"><Banknote size={14} /> How to read this</p>
        <ul className="mt-1.5 list-disc space-y-1 pl-4">
          {(data?.notes ?? []).map((note) => <li key={note}>{note}</li>)}
          <li>A courier cost fills from a real booking. If the courier did not return one, type the charge in the row and save it.</li>
          <li>Every typed or corrected courier cost is saved in the Admin audit log with the old and new value.</li>
          <li>Payment proof is a frozen copy of the split, posted inside the delivery transaction. If a later edit moves a figure, the row shows <b>Proof differs</b> and the frozen amounts stay unchanged.</li>
        </ul>
      </section>
    </div>
  );
}
