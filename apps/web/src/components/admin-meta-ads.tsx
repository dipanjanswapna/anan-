"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, LoaderCircle, Megaphone, ShieldCheck, X } from "lucide-react";
import { toast } from "@/components/toast";

type Campaign = {
  id: string;
  name: string;
  ownerType: string;
  storeName: string | null;
  productName: string | null;
  objective: string;
  status: string;
  approvalStatus: string;
  reviewNote: string | null;
  dailyBudgetPaisa: string | null;
  spendCapPaisa: string | null;
  lastSpendPaisa: string;
  spendCapPercent: number | null;
  capPausedAt: string | null;
  capWarnedAt: string | null;
  syncFailCount: number;
  lastPurchaseValuePaisa: string;
  roas: number | null;
  lastSyncAt: string | null;
  metaCampaignId: string | null;
  adAccountRef: string;
  lastSyncError: string | null;
  createdAt: string;
};

type Snapshot = {
  id: string;
  campaignName: string;
  impressions: string;
  clicks: string;
  spendPaisa: string;
  currency: string;
  purchases: string;
  purchaseValuePaisa: string;
  syncedAt: string;
};

const inputClass = "mt-1 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[11px] font-bold text-[#5e526d]";
const btnClass = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-bold transition disabled:opacity-50";

async function readPayload(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) throw new Error(payload.message || "Request failed.");
  return payload as Record<string, unknown>;
}

function taka(paisa: string | null) {
  if (!paisa) return "—";
  return `৳${(Number(BigInt(paisa)) / 100).toLocaleString("en-BD")}`;
}

export function AdminMetaAds() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [stats, setStats] = useState<{ pending: number; active: number; sellerAccounts: number; companyAccounts: number } | null>(null);
  const [company, setCompany] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">("ALL");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [roasReport, setRoasReport] = useState<{ campaigns: Array<{ id: string; name: string; ownerType: string; storeName: string | null; spendPaisa: string; purchaseValuePaisa: string; roas: number | null }>; totals: { spendPaisa: string; purchaseValuePaisa: string; roas: number | null } } | null>(null);

  // Company account form
  const [companyRef, setCompanyRef] = useState("");
  const [companyToken, setCompanyToken] = useState("");
  const [companyPageId, setCompanyPageId] = useState("");
  const [companyCatalogId, setCompanyCatalogId] = useState("");

  // Company campaign form
  const [cName, setCName] = useState("");
  const [cHeadline, setCHeadline] = useState("");
  const [cText, setCText] = useState("");
  const [cDaily, setCDaily] = useState("1000");
  const [cCap, setCCap] = useState("");
  const [cUrl, setCUrl] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, comp, insights, roas] = await Promise.all([
        fetch("/api/admin/meta-ads/overview", { cache: "no-store" }).then(readPayload),
        fetch("/api/admin/meta-ads/company-account", { cache: "no-store" }).then(readPayload).catch(() => ({})),
        fetch("/api/admin/meta-ads/insights", { cache: "no-store" }).then(readPayload).catch(() => ({ snapshots: [] })),
        fetch("/api/admin/meta-ads/roas", { cache: "no-store" }).then(readPayload).catch(() => null),
      ]);
      setRoasReport(roas as never);
      setCampaigns((overview.campaigns as Campaign[]) ?? []);
      setStats((overview.stats as never) ?? null);
      setCompany(comp);
      setSnapshots((insights.snapshots as Snapshot[]) ?? []);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Meta Ads could not be loaded.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(url: string, success: string, body: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(readPayload);
      toast(success);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Action failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function connectCompany() {
    if (!companyRef.trim() || !companyToken.trim()) {
      toast("Enter the company ad account ID and access token.", "error");
      return;
    }
    setBusy(true);
    try {
      await fetch("/api/admin/meta-ads/company-account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ adAccountRef: companyRef.trim(), accessToken: companyToken, pageId: companyPageId.trim() || undefined, catalogId: companyCatalogId.trim() || undefined }),
      }).then(readPayload);
      setCompanyToken("");
      toast("ANAN company Meta account saved.");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Connect failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function createCompanyCampaign() {
    const daily = Math.round(Number(cDaily || "0") * 100);
    if (!cName.trim() || !cText.trim() || !daily) {
      toast("Enter a campaign name, ad text and daily budget.", "error");
      return;
    }
    setBusy(true);
    try {
      await fetch("/api/admin/meta-ads/campaigns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accountId: "company",
          name: cName.trim(),
          headline: cHeadline.trim() || undefined,
          primaryText: cText.trim(),
          dailyBudgetPaisa: daily,
          ...(cCap.trim() && Number(cCap) >= 1 ? { spendCapPaisa: Math.round(Number(cCap) * 100) } : {}),
          destinationUrl: cUrl.trim() || undefined,
          currency: "BDT",
        }),
      }).then(readPayload);
      toast("Company campaign created at Meta in PAUSED state.");
      setCName("");
      setCHeadline("");
      setCText("");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Campaign could not be created.", "error");
    } finally {
      setBusy(false);
    }
  }

  const visible = campaigns.filter((c) => filter === "ALL" || c.approvalStatus === filter);
  const companyAccount = (company?.account as Record<string, unknown> | null) ?? null;

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-[#5F636E]">
        <LoaderCircle className="animate-spin" size={18} /> Loading Meta Ads…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-extrabold uppercase tracking-[.2em] text-brand-600">Meta Ads Center</p>
        <h1 className="mt-1 text-2xl font-black tracking-tight text-[#282C3F]">Advertising control</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-[#5F636E]">
          Seller campaigns charge the seller&apos;s own Meta ad account. Company campaigns charge ANAN&apos;s account. Review seller
          campaigns here, watch spend and results, and pause anything that needs attention.
        </p>
      </div>

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ["Pending review", String(stats.pending)],
            ["Active at Meta", String(stats.active)],
            ["Seller accounts", String(stats.sellerAccounts)],
            ["Company accounts", String(stats.companyAccounts)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-[#EAEAEC] bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#5F636E]">{label}</p>
              <p className="mt-1 text-xl font-black text-[#282C3F]">{value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-[#282C3F]">
          <ShieldCheck size={18} className="text-brand-600" /> ANAN company Meta account
        </h2>
        <p className="mt-1 text-[12.5px] leading-5 text-[#5F636E]">
          {companyAccount
            ? `Connected: ${String(companyAccount.displayName ?? companyAccount.adAccountRef ?? "ANAN Company")} · ${String(companyAccount.connectionStatus ?? "")}`
            + (companyAccount.tokenStatus === "EXPIRING_SOON" || companyAccount.tokenStatus === "EXPIRED" ? ` · ⚠ Token ${companyAccount.tokenStatus === "EXPIRED" ? "expired" : "expires"} ${String(companyAccount.tokenExpiresAt ?? "").slice(0, 10)} — reconnect soon` : companyAccount.tokenExpiresAt ? ` · Token ends ${String(companyAccount.tokenExpiresAt).slice(0, 10)}` : "")
            : "Not connected yet. Paste the company system-user token (ads_management, ads_read) for ANAN's own ad account, or set META_COMPANY_ACCESS_TOKEN on the server."}
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Company ad account ID
            <input value={companyRef} onChange={(e) => setCompanyRef(e.target.value)} placeholder="act_123456789" className={inputClass} />
          </label>
          <label className={labelClass}>
            Company access token
            <input type="password" autoComplete="off" value={companyToken} onChange={(e) => setCompanyToken(e.target.value)} placeholder="EAAC…" className={inputClass} />
          </label>
          <label className={labelClass}>
            Company Page ID
            <input value={companyPageId} onChange={(e) => setCompanyPageId(e.target.value)} placeholder="Facebook Page ID" className={inputClass} />
          </label>
          <label className={labelClass}>
            Commerce catalog ID (optional)
            <input value={companyCatalogId} onChange={(e) => setCompanyCatalogId(e.target.value)} placeholder="Catalog ID for product sync" className={inputClass} />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void connectCompany()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-[12px] font-bold text-white disabled:opacity-50">
            <Check size={14} /> Save company account
          </button>
          <button type="button" onClick={() => void act("/api/admin/meta-ads/company-account/test", "Company connection works.")} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D5D9] px-3.5 py-2 text-[12px] font-bold text-[#282C3F] disabled:opacity-50">
            Test connection
          </button>
          <button type="button" onClick={() => void act("/api/admin/meta-ads/catalog/sync", "Catalog sync finished.")} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D5D9] px-3.5 py-2 text-[12px] font-bold text-[#282C3F] disabled:opacity-50">
            Sync company catalog
          </button>
        </div>

        <div className="mt-6 border-t border-[#EAEAEC] pt-5">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#282C3F]"><Megaphone size={16} className="text-brand-600" /> New ANAN company campaign</h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Campaign name
              <input value={cName} onChange={(e) => setCName(e.target.value)} placeholder="ANAN Eid Sale" className={inputClass} />
            </label>
            <label className={labelClass}>
              Daily budget (৳)
              <input type="number" min={1} value={cDaily} onChange={(e) => setCDaily(e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Total spend cap (৳, optional)
              <input type="number" min={1} value={cCap} onChange={(e) => setCCap(e.target.value)} placeholder="No limit" className={inputClass} />
            </label>
            <label className={labelClass}>
              Headline (optional)
              <input value={cHeadline} onChange={(e) => setCHeadline(e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Destination URL (optional)
              <input value={cUrl} onChange={(e) => setCUrl(e.target.value)} placeholder="https://anan.com/deals" className={inputClass} />
            </label>
            <label className={`${labelClass} sm:col-span-2`}>
              Ad text
              <textarea value={cText} onChange={(e) => setCText(e.target.value)} rows={3} placeholder="Write the ANAN ad message for Facebook and Instagram…" className={inputClass} />
            </label>
          </div>
          <button type="button" onClick={() => void createCompanyCampaign()} disabled={busy} className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#282C3F] px-3.5 py-2 text-[12px] font-bold text-white disabled:opacity-50">
            Create company campaign (paused)
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-extrabold text-[#282C3F]">Campaigns &amp; review queue</h2>
          <div className="ml-auto flex gap-1.5">
            {(["ALL", "PENDING", "APPROVED", "REJECTED"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${filter === f ? "bg-brand-600 text-white" : "border border-[#D4D5D9] text-[#535766]"}`}>
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 space-y-3">
          {visible.length === 0 ? (
            <p className="rounded-lg bg-[#F5F5F6] px-3 py-3 text-[12.5px] text-[#5F636E]">No campaigns in this view.</p>
          ) : (
            visible.map((c) => (
              <div key={c.id} className="rounded-xl border border-[#EAEAEC] px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#282C3F]">{c.name}</p>
                    <p className="text-[11.5px] text-[#5F636E]">
                      {c.ownerType === "COMPANY" ? "ANAN Company" : `Seller · ${c.storeName ?? "—"}`}
                      {c.productName ? ` · ${c.productName}` : ""} · {taka(c.dailyBudgetPaisa)}/day · {c.approvalStatus} · {c.status} · {c.adAccountRef}
                      {c.spendCapPaisa ? ` · spent ${taka(c.lastSpendPaisa)} of ${taka(c.spendCapPaisa)} cap` : ` · spent ${taka(c.lastSpendPaisa)}`}
                      {c.capPausedAt ? " · ⛔ auto-paused at spend cap" : c.capWarnedAt ? " · ⚠ 80% of spend cap reached" : ""}
                      {c.roas != null ? ` · ROAS ${c.roas.toFixed(2)}x (value ${taka(c.lastPurchaseValuePaisa)})` : ""}
                      {c.syncFailCount >= 3 ? ` · ⚠ sync failed ${c.syncFailCount}x in a row` : ""}
                      {c.lastSyncAt ? ` · synced ${c.lastSyncAt.slice(0, 16).replace("T", " ")}` : ""}
                      {c.reviewNote ? ` · ${c.reviewNote}` : ""}
                      {c.lastSyncError ? ` · sync: ${c.lastSyncError}` : ""}
                    </p>
                  {c.spendCapPercent != null ? (
                    <div className="mt-1.5 h-1.5 w-48 max-w-full rounded-full bg-[#EAEAEC]" role="progressbar" aria-valuenow={Math.min(100, c.spendCapPercent)} aria-valuemin={0} aria-valuemax={100}>
                      <div className={`h-full rounded-full ${c.spendCapPercent >= 100 ? "bg-rose-600" : c.spendCapPercent >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, c.spendCapPercent)}%` }} />
                    </div>
                  ) : null}
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <input
                    value={reviewNotes[c.id] ?? ""}
                    onChange={(e) => setReviewNotes((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    placeholder="Review note (optional)"
                    className="h-8 w-56 rounded-lg border border-[#EAEAEC] px-2.5 text-[12px] outline-none focus:border-brand-400"
                  />
                  <button type="button" disabled={busy} onClick={() => void act(`/api/admin/meta-ads/campaigns/${c.id}/review`, "Campaign approved.", { decision: "APPROVED", note: reviewNotes[c.id] ?? "" })} className={`${btnClass} bg-emerald-600 text-white`}>
                    <Check size={13} /> Approve
                  </button>
                  <button type="button" disabled={busy} onClick={() => void act(`/api/admin/meta-ads/campaigns/${c.id}/review`, "Campaign rejected.", { decision: "REJECTED", note: reviewNotes[c.id] ?? "" })} className={`${btnClass} border border-[#FECDD3] text-[#BE123C]`}>
                    <X size={13} /> Reject
                  </button>
                  {c.approvalStatus === "APPROVED" && c.status !== "ACTIVE" && c.metaCampaignId ? (
                    <button type="button" disabled={busy} onClick={() => void act(`/api/admin/meta-ads/campaigns/${c.id}/activate`, "Campaign live at Meta.")} className={`${btnClass} bg-[#282C3F] text-white`}>Activate</button>
                  ) : null}
                  {c.status === "ACTIVE" ? (
                    <button type="button" disabled={busy} onClick={() => void act(`/api/admin/meta-ads/campaigns/${c.id}/pause`, "Campaign paused.")} className={`${btnClass} border border-[#D4D5D9] text-[#282C3F]`}>Pause</button>
                  ) : null}
                  {c.metaCampaignId ? (
                    <button type="button" disabled={busy} onClick={() => void act(`/api/admin/meta-ads/campaigns/${c.id}/sync`, "Insights synced.")} className={`${btnClass} border border-[#D4D5D9] text-[#282C3F]`}>Sync insights</button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <h2 className="text-base font-extrabold text-[#282C3F]">Spend report (ROAS)</h2>
        <p className="mt-1 text-[12.5px] text-[#5F636E]">ROAS = purchase value from Meta ÷ ad spend. 2.00x means ৳2 of purchases for every ৳1 spent.</p>
        {roasReport ? (
          <div className="mt-3">
            <p className="text-[12px] font-bold text-[#282C3F]">
              Total spend {taka(roasReport.totals.spendPaisa)} · Purchase value {taka(roasReport.totals.purchaseValuePaisa)} · Overall ROAS {roasReport.totals.roas != null ? `${roasReport.totals.roas.toFixed(2)}x` : "—"}
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#EAEAEC] text-[#5F636E]">
                    <th className="py-2 pr-3 font-bold">Campaign</th>
                    <th className="py-2 pr-3 font-bold">Owner</th>
                    <th className="py-2 pr-3 font-bold">Spend</th>
                    <th className="py-2 pr-3 font-bold">Purchase value</th>
                    <th className="py-2 font-bold">ROAS</th>
                  </tr>
                </thead>
                <tbody>
                  {roasReport.campaigns.length === 0 ? (
                    <tr><td colSpan={5} className="py-4 text-[#5F636E]">No spend synced yet. ROAS appears after the first insights sync with purchases.</td></tr>
                  ) : (
                    roasReport.campaigns.map((r) => (
                      <tr key={r.id} className="border-b border-[#F0F0F1]">
                        <td className="py-2 pr-3 font-semibold text-[#282C3F]">{r.name}</td>
                        <td className="py-2 pr-3">{r.ownerType === "COMPANY" ? "ANAN Company" : r.storeName ?? "Seller"}</td>
                        <td className="py-2 pr-3">{taka(r.spendPaisa)}</td>
                        <td className="py-2 pr-3">{taka(r.purchaseValuePaisa)}</td>
                        <td className="py-2 font-bold">{r.roas != null ? `${r.roas.toFixed(2)}x` : "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-[12.5px] text-[#5F636E]">Spend report could not be loaded.</p>
        )}
      </section>

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <h2 className="text-base font-extrabold text-[#282C3F]">Latest Insights from Meta</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#EAEAEC] text-[#5F636E]">
                <th className="py-2 pr-3 font-bold">Campaign</th>
                <th className="py-2 pr-3 font-bold">Impressions</th>
                <th className="py-2 pr-3 font-bold">Clicks</th>
                <th className="py-2 pr-3 font-bold">Spend</th>
                <th className="py-2 pr-3 font-bold">Purchases</th>
                <th className="py-2 font-bold">Synced</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.length === 0 ? (
                <tr><td colSpan={6} className="py-4 text-[#5F636E]">No synced Insights yet. Use “Sync insights” on a live campaign.</td></tr>
              ) : (
                snapshots.slice(0, 25).map((s) => (
                  <tr key={s.id} className="border-b border-[#F0F0F1]">
                    <td className="py-2 pr-3 font-semibold text-[#282C3F]">{s.campaignName}</td>
                    <td className="py-2 pr-3">{Number(s.impressions).toLocaleString("en-BD")}</td>
                    <td className="py-2 pr-3">{Number(s.clicks).toLocaleString("en-BD")}</td>
                    <td className="py-2 pr-3">{taka(s.spendPaisa)} {s.currency}</td>
                    <td className="py-2 pr-3">{s.purchases}</td>
                    <td className="py-2 text-[#5F636E]">{new Date(s.syncedAt).toLocaleString("en-BD")}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
