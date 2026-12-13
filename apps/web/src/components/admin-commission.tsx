"use client";

import { useEffect, useState } from "react";
import { BadgePercent, CircleAlert, LoaderCircle, Save } from "lucide-react";
import { formatTaka, prettyStatus } from "@/lib/format";
import { toast } from "@/components/toast";

type StoreRow = {
  id: string; storeName: string; storeSlug: string; status: string; commissionRateBps: number;
  effectiveRateBps?: number; followsDefault?: boolean;
  products: number; earnedCommissionPaisa: string;
};
type Change = {
  id: string; scope: "DEFAULT" | "STORE"; storeName: string; oldRateBps: number; newRateBps: number;
  reason: string | null; sellerProfileId: string | null; createdAt: string;
};
type Scheduled = {
  id: string; scope: "DEFAULT" | "STORE"; storeName: string; rateBps: number; effectiveAt: string; reason: string | null;
  reminderAttempts?: number; reminderFailed?: boolean;
};
type Payload = {
  policy: { defaultRateBps: number; updatedAt: string; minRateBps: number; maxRateBps: number };
  stores: StoreRow[];
  changes: Change[];
  scheduled: Scheduled[];
  totalCommissionPaisa: string;
};

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;
/** Bangladesh has a fixed UTC+6 offset and no daylight saving. */
const dhakaTime = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" })} Dhaka`;
/** A datetime-local value is Dhaka wall time; keep the +06:00 offset. */
const dhakaLocalToIso = (local: string) => (local ? new Date(`${local}:00+06:00`).toISOString() : undefined);
const dhakaNowForInput = () => {
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Dhaka", dateStyle: "short", timeStyle: "short" }).format(new Date());
  return parts.replace(" ", "T");
};

export function AdminCommission() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [defaultRate, setDefaultRate] = useState("");
  const [reason, setReason] = useState("");
  const [applyToStores, setApplyToStores] = useState(false);
  const [moveZeroRateStores, setMoveZeroRateStores] = useState(false);
  const [storeRates, setStoreRates] = useState<Record<string, string>>({});
  const [defaultEffectiveAt, setDefaultEffectiveAt] = useState("");
  const [storeEffectiveAt, setStoreEffectiveAt] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/commission", { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/admin/login"); return; }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to load commission settings.");
      setData(payload as Payload);
      setDefaultRate((payload.policy.defaultRateBps / 100).toFixed(2));
      setStoreRates(Object.fromEntries((payload.stores as StoreRow[]).map((store) => [store.id, (store.commissionRateBps / 100).toFixed(2)])));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load commission settings.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const timer = setInterval(() => { if (!busy) void load(); }, 60000);
    const onVisibility = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [busy]);

  async function save(path: string, rate: string, label: string, extra: Record<string, unknown> = {}) {
    const value = Number(rate);
    if (!Number.isFinite(value) || value < 0 || value > 50) { setError("Enter a rate between 0% and 50%."); return; }
    setBusy(label); setError("");
    try {
      const response = await fetch(path, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rateBps: Math.round(value * 100), ...(reason.trim() ? { reason: reason.trim() } : {}), ...extra }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to save the commission rate.");
      toast(payload.message || "Commission saved");
      setReason("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the commission rate.");
    } finally { setBusy(""); }
  }

  async function cancelSchedule(id: string) {
    setBusy(`cancel-${id}`); setError("");
    try {
      const response = await fetch(`/api/admin/commission/schedules/${id}`, { method: "DELETE", cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to cancel the schedule.");
      toast(payload.message || "Scheduled change cancelled");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to cancel the schedule.");
    } finally { setBusy(""); }
  }

  async function testEmail() {
    setTesting(true); setTestResult("");
    try {
      const response = await fetch("/api/admin/commission/test-email", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to send the test email.");
      setTestResult(payload.message || (payload.sent ? "Test email sent." : "Email is not configured."));
      toast(payload.message || "Test email checked");
    } catch (cause) {
      setTestResult(cause instanceof Error ? cause.message : "Unable to send the test email.");
    } finally { setTesting(false); }
  }

  if (loading && !data) {
    return <div className="flex items-center gap-2 p-10 text-sm text-[#8d809d]"><LoaderCircle size={18} className="animate-spin" /> Loading commission settings…</div>;
  }

  return (
    <div className="space-y-5">
      <section>
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#C21847]">Finance operations</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#282C3F]">Commission</h1>
        <p className="mt-1 text-xs text-[#5F636E]">
          ANAN&apos;s share of each delivered sale. Seller-funded coupons lower the base; platform-funded discounts do not.
        </p>
      </section>

      {error ? <div className="flex items-start justify-between gap-2 rounded-[4px] border border-red-200 bg-red-50 p-3 text-xs text-red-700"><span className="flex items-start gap-2"><CircleAlert size={15} className="mt-0.5 shrink-0" /> {error}</span><button type="button" onClick={() => void load()} className="shrink-0 rounded-[3px] border border-red-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.04em] text-red-700 hover:bg-red-100">Retry</button></div> : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[
          ["Default rate", percent(data?.policy.defaultRateBps ?? 0), "New approved sellers"],
          ["Commission earned", formatTaka(data?.totalCommissionPaisa ?? "0"), "Delivered orders, all time"],
          ["Stores", String(data?.stores.length ?? 0), "With their own saved rate"],
        ].map(([label, value, help]) => (
          <div key={label} className="rounded-[10px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#5F636E]">{label}</p>
            <p className="mt-1.5 text-xl font-extrabold text-[#282C3F]">{value}</p>
            <p className="mt-0.5 text-[10px] text-[#5F636E]">{help}</p>
          </div>
        ))}
      </section>

      <section className="rounded-[10px] border border-[#EAEAEC] bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#282C3F]">Default commission</h2>
            <p className="mt-0.5 text-[11px] text-[#5F636E]">
              Used when a seller application is approved. Last changed {data ? dhakaTime(data.policy.updatedAt) : "—"}.
            </p>
          </div>
          <BadgePercent size={18} className="text-[#C21847]" />
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-[10px] font-bold text-[#535766]">Rate %
            <input value={defaultRate} onChange={(event) => setDefaultRate(event.target.value)} type="number" min={data?.policy.minRateBps ? data.policy.minRateBps / 100 : 0} max={50} step={0.1} className="mt-1 block w-24 rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-xs font-normal" />
          </label>
          <label className="min-w-[220px] flex-1 text-[10px] font-bold text-[#535766]">Reason (optional)
            <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} placeholder="Why this change?" className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-xs font-normal" />
          </label>
          <label className="flex items-center gap-2 pb-2 text-[11px] font-semibold text-[#535766]">
            <input type="checkbox" checked={applyToStores} onChange={(event) => setApplyToStores(event.target.checked)} />
            Also move stores still on the old default
          </label>
          <label className="flex items-center gap-2 pb-2 text-[11px] font-semibold text-[#535766]">
            <input type="checkbox" checked={moveZeroRateStores} onChange={(event) => setMoveZeroRateStores(event.target.checked)} />
            Also move 0% stores (no commission today)
          </label>
          <label className="text-[10px] font-bold text-[#535766]">Effective from (Dhaka, optional)
            <input value={defaultEffectiveAt} onChange={(event) => setDefaultEffectiveAt(event.target.value)} type="datetime-local" min={dhakaNowForInput()} className="mt-1 block w-48 rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-xs font-normal" />
          </label>
          <button type="button" onClick={() => void save("/api/admin/commission/default", defaultRate, "default", { applyToStores, moveZeroRateStores, ...(defaultEffectiveAt ? { effectiveAt: dhakaLocalToIso(defaultEffectiveAt) } : {}) })} disabled={busy === "default"} className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white disabled:opacity-60">
            {busy === "default" ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />} Save default
          </button>
        </div>
        <p className="mt-2 text-[10px] text-[#5F636E]">A delivered order keeps the rate it was charged with. Changing a rate never rewrites past earnings. Every moved store gets a seller notification, and the email goes out when it is configured. A future date becomes a scheduled change. All times are Dhaka (UTC+6).</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void testEmail()} disabled={testing} className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-1.5 text-[10px] font-bold text-[#535766] hover:border-[#282C3F] disabled:opacity-60">
            {testing ? <LoaderCircle size={12} className="animate-spin" /> : null} Send test email
          </button>
          {testResult ? <p className="text-[10px] text-[#5F636E]">{testResult}</p> : null}
        </div>
      </section>

      <section className="rounded-[10px] border border-[#EAEAEC] bg-white">
        <div className="border-b border-[#EAEAEC] p-4">
          <h2 className="text-sm font-extrabold text-[#282C3F]">Store rates</h2>
          <p className="mt-0.5 text-[11px] text-[#5F636E]">Each store can differ. Save sets the rate for future checkouts only.</p>
        </div>
        <div className="max-h-[420px] overflow-auto soft-scrollbar">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="sticky top-0 bg-[#FAFAFB] text-[10px] uppercase tracking-wider text-[#5F636E]">
              <tr>
                <th className="px-4 py-2 font-bold">Store</th>
                <th className="px-4 py-2 font-bold">Status</th>
                <th className="px-4 py-2 font-bold">Products</th>
                <th className="px-4 py-2 font-bold">Commission earned</th>
                <th className="px-4 py-2 font-bold">Rate %</th>
                <th className="px-4 py-2 font-bold">Effective from</th>
                <th className="px-4 py-2 font-bold"><span className="sr-only">Save</span></th>
              </tr>
            </thead>
            <tbody>
              {(data?.stores ?? []).map((store) => (
                <tr key={store.id} className="border-t border-[#F4F2F6]">
                  <td className="px-4 py-2">
                    <p className="font-bold text-[#282C3F]">{store.storeName}</p>
                    <p className="text-[10px] text-[#5F636E]">{store.storeSlug}</p>
                  </td>
                  <td className="px-4 py-2 text-[#535766]">{prettyStatus(store.status)}</td>
                  <td className="px-4 py-2 text-[#535766]">{store.products}</td>
                  <td className="px-4 py-2 font-semibold text-[#282C3F]">{formatTaka(store.earnedCommissionPaisa)}</td>
                  <td className="px-4 py-2">
                    <input value={storeRates[store.id] ?? ""} onChange={(event) => setStoreRates((rows) => ({ ...rows, [store.id]: event.target.value }))} type="number" min={0} max={50} step={0.1} className="w-20 rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-xs" />
                    {store.followsDefault ? (
                      <p className="mt-1 text-[9.5px] font-bold text-amber-700">
                        Follows platform default ({percent(store.effectiveRateBps ?? 0)})
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">
                    <input value={storeEffectiveAt[store.id] ?? ""} onChange={(event) => setStoreEffectiveAt((rows) => ({ ...rows, [store.id]: event.target.value }))} type="datetime-local" min={dhakaNowForInput()} className="w-44 rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-[10px]" />
                  </td>
                  <td className="px-4 py-2">
                    <button type="button" onClick={() => void save(`/api/admin/commission/stores/${store.id}`, storeRates[store.id] ?? "", store.id, storeEffectiveAt[store.id] ? { effectiveAt: dhakaLocalToIso(storeEffectiveAt[store.id]) } : {})} disabled={busy === store.id} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-[#535766] hover:border-[#282C3F] disabled:opacity-60">
                      {busy === store.id ? "Saving…" : "Save"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {data?.scheduled?.length ? (
        <section className="rounded-[10px] border border-[#EAEAEC] bg-white p-4">
          <h2 className="text-sm font-extrabold text-[#282C3F]">Scheduled changes</h2>
          <p className="mt-0.5 text-[11px] text-[#5F636E]">The API applies these at the stated time, then notifies the seller.</p>
          <ul className="mt-3 divide-y divide-[#F4F2F6] text-xs">
            {data.scheduled.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-bold text-[#282C3F]">{row.storeName}</p>
                  <p className="text-[10px] text-[#5F636E]">{row.scope === "DEFAULT" ? "Platform default" : "Store rate"} → {percent(row.rateBps)}{row.reason ? ` · ${row.reason}` : ""}</p>
                  {row.reminderFailed ? (
                    <p className="mt-0.5 text-[10px] font-bold text-rose-700">Reminder email failed {row.reminderAttempts} times. Tell the seller directly.</p>
                  ) : row.reminderAttempts ? (
                    <p className="mt-0.5 text-[10px] text-[#5F636E]">Reminder retry {row.reminderAttempts} of 3.</p>
                  ) : null}
                </div>
                <span className="flex items-center gap-2">
                  <span className="rounded-full border border-[#EAEAEC] px-2 py-0.5 text-[10px] font-bold text-[#535766]">From {dhakaTime(row.effectiveAt)}</span>
                  <button type="button" onClick={() => void cancelSchedule(row.id)} disabled={busy === `cancel-${row.id}`} className="rounded-[4px] border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60">
                    {busy === `cancel-${row.id}` ? "Cancelling…" : "Cancel"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-[10px] border border-[#EAEAEC] bg-white p-4">
        <h2 className="text-sm font-extrabold text-[#282C3F]">Recent changes</h2>
        {!data?.changes.length ? (
          <p className="mt-2 text-[11px] text-[#5F636E]">No commission change has been recorded yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#F4F2F6] text-xs">
            {data.changes.map((change) => (
              <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-bold text-[#282C3F]">{change.storeName}</p>
                  <p className="text-[10px] text-[#5F636E]">
                    {change.scope === "DEFAULT" ? "Platform default" : "Store rate"} · {percent(change.oldRateBps)} → {percent(change.newRateBps)}
                    {change.reason ? ` · ${change.reason}` : ""}
                  </p>
                </div>
                <span className="text-[10px] text-[#5F636E]">{dhakaTime(change.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
