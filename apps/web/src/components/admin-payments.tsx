"use client";

import { useEffect, useState } from "react";
import { Check, CreditCard, LoaderCircle, RefreshCw, ShieldAlert, Smartphone, X } from "lucide-react";
import { formatTaka } from "@/lib/format";

type Setting = {
  platform: "BKASH" | "NAGAD" | "ROCKET" | "UPAY";
  label: string;
  enabled: boolean;
  accountNumber: string;
  accountName: string;
  instructions: string;
};
type AdminPayment = {
  id: string; orderId: string; platform: string; label: string; senderNumber: string; trxId: string;
  amountPaisa: string; status: string; source: string; note: string | null; createdAt: string; verifiedAt: string | null;
};
type Incoming = {
  id: string; platform: string; trxId: string; amountPaisa: string; sender: string;
  matchedPaymentId: string | null; receivedAt: string;
};
type Overview = {
  settings: Setting[];
  payments: AdminPayment[];
  incoming: Incoming[];
  counts: { pending: number; verified: number };
  webhookConfigured: boolean;
};

const field = "mt-1 h-10 w-full rounded-lg border border-[#e8e1f0] bg-white px-3 text-[12.5px] text-[#302344] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";

export function AdminPayments() {
  const [data, setData] = useState<Overview | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Setting>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rejectNote, setRejectNote] = useState<Record<string, string>>({});
  const [webhookUrl, setWebhookUrl] = useState("");

  async function load() {
    const response = await fetch("/api/admin/mfs/overview", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/admin/login");
      return;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load payment settings.");
    const next = payload as Overview;
    setData(next);
    setDrafts(Object.fromEntries(next.settings.map((setting) => [setting.platform, { ...setting }])));
  }

  useEffect(() => {
    setWebhookUrl(`${window.location.origin}/api/payments/mfs/webhook`);
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load payment settings."));
  }, []);

  async function save(platform: string, patch: Partial<Setting>) {
    const draft = drafts[platform];
    if (!draft) return;
    const next = { ...draft, ...patch };
    setDrafts((current) => ({ ...current, [platform]: next }));
    setBusy(platform);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/mfs/settings/${platform}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled: next.enabled,
          accountNumber: next.accountNumber,
          accountName: next.accountName,
          instructions: next.instructions,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The setting was not saved.");
      setNotice(payload.message ?? "Saved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The setting was not saved.");
    } finally {
      setBusy("");
    }
  }

  async function decide(id: string, action: "approve" | "reject") {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/mfs/payments/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "reject" ? { note: rejectNote[id] ?? "" } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "The payment was not updated.");
      setNotice(payload.message ?? "Updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The payment was not updated.");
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
          <p className="flex items-center gap-2 text-sm text-[#7b6d8c]"><LoaderCircle size={15} className="animate-spin" /> Loading payment settings…</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Payments</p>
          <h1 className="mt-1 text-2xl font-extrabold text-[#24143f]">Mobile money & cash on delivery</h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#7b6d8c]">
            Switch a personal number on to offer it at checkout. Buyers send the money to that number and submit the
            transaction ID. The SMS forwarder confirms it automatically; you can also approve or reject by hand.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load().catch(() => setError("Unable to refresh."))}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#e8e1f0] bg-white px-3 text-[11px] font-bold text-[#5e526d]"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </header>

      {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">{notice}</p> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {data.settings.map((setting) => {
          const draft = drafts[setting.platform] ?? setting;
          return (
            <section key={setting.platform} className={`rounded-2xl border bg-white p-4 ${draft.enabled ? "border-emerald-200" : "border-[#eeeaf3]"}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#302344]">
                  <Smartphone size={14} className="text-brand-600" /> {setting.label}
                </h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enabled}
                  aria-label={`Enable ${setting.label}`}
                  disabled={busy === setting.platform}
                  onClick={() => void save(setting.platform, { enabled: !draft.enabled })}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${draft.enabled ? "bg-emerald-500" : "bg-[#d8d2e2]"}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${draft.enabled ? "left-[22px]" : "left-0.5"}`} />
                </button>
              </div>
              <p className={`mt-1 text-[10px] font-bold uppercase tracking-[.1em] ${draft.enabled ? "text-emerald-700" : "text-[#a096ad]"}`}>
                {draft.enabled ? "On · shown at checkout" : "Off · hidden at checkout"}
              </p>
              <div className="mt-3 space-y-2">
                <label className={labelClass}>
                  Receiving number
                  <input
                    className={field}
                    inputMode="numeric"
                    placeholder="01XXXXXXXXX"
                    maxLength={11}
                    value={draft.accountNumber}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [setting.platform]: { ...draft, accountNumber: event.target.value.replace(/[^0-9]/g, "").slice(0, 11) },
                      }))
                    }
                  />
                </label>
                <label className={labelClass}>
                  Account name
                  <input
                    className={field}
                    maxLength={80}
                    placeholder="ANAN Store"
                    value={draft.accountName}
                    onChange={(event) =>
                      setDrafts((current) => ({ ...current, [setting.platform]: { ...draft, accountName: event.target.value } }))
                    }
                  />
                </label>
                <label className={labelClass}>
                  Buyer instructions
                  <textarea
                    className={`${field} h-auto py-2`}
                    rows={2}
                    maxLength={400}
                    placeholder="Send money, then copy the TrxID from the SMS."
                    value={draft.instructions}
                    onChange={(event) =>
                      setDrafts((current) => ({ ...current, [setting.platform]: { ...draft, instructions: event.target.value } }))
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={busy === setting.platform}
                  onClick={() => void save(setting.platform, {})}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#24143f] text-[11px] font-extrabold text-white disabled:opacity-60"
                >
                  {busy === setting.platform ? <LoaderCircle size={12} className="animate-spin" /> : <Check size={12} />} Save {setting.label}
                </button>
              </div>
            </section>
          );
        })}
      </div>

      <section className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#302344]">
              <CreditCard size={14} className="text-brand-600" /> Payment claims
            </h2>
            <p className="mt-1 text-[11px] text-[#7b6d8c]">Pending {data.counts.pending} · verified {data.counts.verified}</p>
          </div>
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${data.webhookConfigured ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
            {data.webhookConfigured ? <Check size={11} /> : <ShieldAlert size={11} />}
            {data.webhookConfigured ? "SMS auto-check on" : "SMS auto-check off"}
          </span>
        </div>
        {data.payments.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[11.5px]">
              <thead className="text-[9.5px] font-bold uppercase tracking-[.1em] text-[#a096ad]">
                <tr>
                  <th className="pb-2">Platform</th>
                  <th className="pb-2">Order</th>
                  <th className="pb-2">Sender</th>
                  <th className="pb-2">TrxID</th>
                  <th className="pb-2">Amount</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f2eef7]">
                {data.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td className="py-2 font-bold text-[#302344]">{payment.label}</td>
                    <td className="py-2 font-mono text-[10.5px] text-[#7b6d8c]">{payment.orderId.slice(0, 12)}…</td>
                    <td className="py-2">{payment.senderNumber}</td>
                    <td className="py-2 font-mono">{payment.trxId}</td>
                    <td className="py-2 font-bold">{formatTaka(payment.amountPaisa)}</td>
                    <td className="py-2">
                      <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${payment.status === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : payment.status === "REJECTED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
                        {payment.status}
                      </span>
                      {payment.note ? <p className="mt-0.5 max-w-[220px] text-[9.5px] text-[#8b7f9b]">{payment.note}</p> : null}
                    </td>
                    <td className="py-2">
                      {payment.status === "PENDING" ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy === payment.id}
                            onClick={() => void decide(payment.id, "approve")}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2 text-[10px] font-bold text-white disabled:opacity-60"
                          >
                            <Check size={10} /> Approve
                          </button>
                          <input
                            className="h-7 w-28 rounded-md border border-[#e8e1f0] px-2 text-[10px]"
                            placeholder="Reason"
                            maxLength={200}
                            value={rejectNote[payment.id] ?? ""}
                            onChange={(event) => setRejectNote((current) => ({ ...current, [payment.id]: event.target.value }))}
                          />
                          <button
                            type="button"
                            disabled={busy === payment.id}
                            onClick={() => void decide(payment.id, "reject")}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-200 px-2 text-[10px] font-bold text-rose-700 disabled:opacity-60"
                          >
                            <X size={10} /> Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-[#a096ad]">{payment.source}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-[#e3dbea] bg-[#fcfbfe] px-4 py-6 text-center text-[11.5px] text-[#8b7f9b]">
            No buyer has submitted a mobile money payment yet.
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
        <h2 className="text-[13px] font-extrabold text-[#302344]">SMS forwarder</h2>
        <p className="mt-1 text-[11.5px] leading-5 text-[#7b6d8c]">
          Install the Android forwarder app (PayTrace SxR or bKash Sync) on the phone that holds the receiving SIM.
          Set its server URL to the address below and its key to the shared secret from{" "}
          <code className="rounded bg-[#f4f0fa] px-1 font-mono text-[10.5px]">MFS_WEBHOOK_SECRET</code>.
        </p>
        <div className="mt-2 rounded-lg border border-[#e8e1f0] bg-[#fcfbfe] px-3 py-2">
          <p className="text-[9.5px] font-bold uppercase tracking-[.1em] text-[#a096ad]">POST endpoint</p>
          <p className="break-all font-mono text-[11px] font-bold text-[#302344]">{webhookUrl}</p>
          <p className="mt-1 text-[10px] text-[#8b7f9b]">Header: <span className="font-mono">Authorization: Bearer &lt;secret&gt;</span></p>
        </div>
        {data.incoming.length ? (
          <ul className="mt-3 space-y-1.5">
            {data.incoming.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#faf8fd] px-3 py-2 text-[10.5px]">
                <span className="font-bold text-[#302344]">{row.platform} · {formatTaka(row.amountPaisa)}</span>
                <span className="font-mono text-[#5e526d]">{row.sender} · {row.trxId}</span>
                <span className={row.matchedPaymentId ? "font-bold text-emerald-700" : "text-[#8b7f9b]"}>
                  {row.matchedPaymentId ? "matched" : "waiting for buyer"} · {new Date(row.receivedAt).toLocaleString("en-BD")}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[11px] text-[#8b7f9b]">No forwarded SMS has arrived yet.</p>
        )}
      </section>
    </div>
  );
}
