"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { confirmAction } from "@/components/confirm-dialog";
import { Check, LoaderCircle, Megaphone, PlugZap, Trash2 } from "lucide-react";
import { toast } from "@/components/toast";

type MetaAccount = {
  id: string;
  ownerType: string;
  label: string;
  adAccountRef: string;
  displayName: string | null;
  pageId: string | null;
  pageName: string | null;
  instagramAccountId: string | null;
  catalogId: string | null;
  isActive: boolean;
  isDefault: boolean;
  connectionStatus: string;
  lastTestedAt: string | null;
  lastTestError: string | null;
  hasCredentials: boolean;
  tokenExpiresAt: string | null;
  tokenStatus: string;
  discoveredPages?: Array<{ id: string; name: string }>;
};

type Campaign = {
  id: string;
  name: string;
  objective: string;
  status: string;
  approvalStatus: string;
  reviewNote: string | null;
  productName: string | null;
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
  lastSyncError: string | null;
  createdAt: string;
};

type Product = { id: string; name: string; pricePaisa: string; stockOnHand: number; imageUrl: string | null };

const inputClass = "mt-1 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[11px] font-bold text-[#5e526d]";
const btnClass = "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-bold transition disabled:opacity-50";

async function readPayload(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) throw new Error(payload.message || "Request failed.");
  return payload as Record<string, unknown>;
}

function takaFromPaisa(paisa: string | null) {
  if (!paisa) return "—";
  return `৳${(Number(BigInt(paisa)) / 100).toLocaleString("en-BD")}`;
}

export function SellerMetaAds() {
  const [accounts, setAccounts] = useState<MetaAccount[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [adAccountRef, setAdAccountRef] = useState("");
  const [pageId, setPageId] = useState("");
  const [discovered, setDiscovered] = useState<{ adAccounts: Array<{ id: string; name?: string }>; pages: Array<{ id: string; name: string }> } | null>(null);
  const [oauthEnabled, setOauthEnabled] = useState(false);

  // Campaign form
  const [productId, setProductId] = useState("");
  const [name, setName] = useState("");
  const [headline, setHeadline] = useState("");
  const [primaryText, setPrimaryText] = useState("");
  const [dailyTaka, setDailyTaka] = useState("500");
  const [capTaka, setCapTaka] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [acc, camp, prod] = await Promise.all([
        fetch("/api/seller/meta-ads/accounts", { cache: "no-store" }).then(readPayload),
        fetch("/api/seller/meta-ads/campaigns", { cache: "no-store" }).then(readPayload).catch(() => ({ campaigns: [] })),
        fetch("/api/seller/meta-ads/products", { cache: "no-store" }).then(readPayload).catch(() => ({ products: [] })),
      ]);
      setAccounts((acc.accounts as MetaAccount[]) ?? []);
      setOauthEnabled(Boolean(acc.oauthEnabled));
      setCampaigns((camp.campaigns as Campaign[]) ?? []);
      setProducts((prod.products as Product[]) ?? []);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Meta Ads could not be loaded.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const chosenProduct = useMemo(() => products.find((p) => p.id === productId) ?? null, [products, productId]);

  async function discover() {
    if (!token.trim()) {
      toast("Paste your Meta access token first.", "error");
      return;
    }
    setBusy(true);
    try {
      const payload = await fetch("/api/seller/meta-ads/accounts/discover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessToken: token }),
      }).then(readPayload);
      const found = payload as unknown as { adAccounts: Array<{ id: string; name?: string }>; pages: Array<{ id: string; name: string }> };
      setDiscovered(found);
      if (found.adAccounts[0] && !adAccountRef) setAdAccountRef(found.adAccounts[0].id);
      if (found.pages[0] && !pageId) setPageId(found.pages[0].id);
      toast("Meta accounts and Pages found.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not read this token.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    if (!adAccountRef.trim() || !token.trim()) {
      toast("Enter your ad account ID and access token.", "error");
      return;
    }
    setBusy(true);
    try {
      await fetch("/api/seller/meta-ads/accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ adAccountRef: adAccountRef.trim(), accessToken: token, pageId: pageId.trim() || undefined }),
      }).then(readPayload);
      setToken("");
      toast("Ad account connected. Your campaigns will charge this account.");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Connect failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function oauthStart() {
    setBusy(true);
    try {
      const payload = await fetch("/api/seller/meta-ads/oauth/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerType: "SELLER" }),
      }).then(readPayload);
      const url = payload.authorizeUrl as string | undefined;
      if (url) window.location.assign(url);
      else toast("Facebook Login is not available yet.", "error");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not start Facebook Login.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function createCampaign() {
    const daily = Math.round(Number(dailyTaka || "0") * 100);
    if (!name.trim() || !primaryText.trim()) {
      toast("Enter a campaign name and ad text.", "error");
      return;
    }
    if (!daily || daily < 100) {
      toast("Daily budget must be at least ৳1.", "error");
      return;
    }
    setBusy(true);
    try {
      const payload = await fetch("/api/seller/meta-ads/campaigns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accountId: accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? "",
          productId: productId || undefined,
          name: name.trim(),
          headline: headline.trim() || undefined,
          primaryText: primaryText.trim(),
          dailyBudgetPaisa: daily,
          ...(capTaka.trim() && Number(capTaka) >= 1 ? { spendCapPaisa: Math.round(Number(capTaka) * 100) } : {}),
          currency: "BDT",
          imageUrl: chosenProduct?.imageUrl ?? undefined,
        }),
      }).then(readPayload);
      toast("Campaign saved. It waits for Admin approval before it can go live.");
      void payload;
      setName("");
      setHeadline("");
      setPrimaryText("");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Campaign could not be created.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function campaignAction(id: string, action: "activate" | "pause" | "sync") {
    setBusy(true);
    try {
      await fetch(`/api/seller/meta-ads/campaigns/${id}/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) }).then(readPayload);
      toast(action === "activate" ? "Campaign is live at Meta." : action === "pause" ? "Campaign paused." : "Insights synced.");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Action failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function testAccount(id: string) {
    setBusy(true);
    try {
      await fetch(`/api/seller/meta-ads/accounts/${id}/test`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) }).then(readPayload);
      toast("Meta connection works.");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Test failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function disconnectAccount(id: string) {
    if (!(await confirmAction({ title: "Disconnect this Meta ad account?", message: "Its saved token will be removed.", confirmLabel: "Disconnect", danger: true }))) return;
    setBusy(true);
    try {
      await fetch(`/api/seller/meta-ads/accounts/${id}`, { method: "DELETE" }).then(readPayload);
      toast("Meta account disconnected.");
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Disconnect failed.", "error");
    } finally {
      setBusy(false);
    }
  }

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
        <h1 className="mt-1 text-2xl font-black tracking-tight text-[#282C3F]">Advertise with your own Meta account</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-[#5F636E]">
          Connect your Meta Business ad account. Ad spend is charged to YOUR ad account, never to ANAN. A campaign waits for Admin
          approval, then you can activate it. It stays paused at Meta until you activate it.
        </p>
      </div>

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-[#282C3F]">
          <PlugZap size={18} className="text-brand-600" /> 1 · Connect your Meta ad account
        </h2>
        {oauthEnabled ? (
          <button type="button" onClick={() => void oauthStart()} disabled={busy} className={`${btnClass} mt-4 bg-[#1877F2] text-white hover:bg-[#1669d9]`}>
            Continue with Facebook Login
          </button>
        ) : (
          <p className="mt-3 rounded-lg bg-[#FFF7ED] px-3 py-2.5 text-[12px] leading-5 text-[#9A6B2F]">
            Facebook Login is not set up on ANAN yet, so connect with a Meta access token instead. In Meta Business Suite, create a
            system user (or use Graph Explorer) with <strong>ads_management</strong> and <strong>ads_read</strong> permission for your
            ad account, then paste the token here. It is stored encrypted and never shown again.
          </p>
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Meta access token
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAAC…" className={inputClass} />
          </label>
          <label className={labelClass}>
            Ad account ID
            <input value={adAccountRef} onChange={(e) => setAdAccountRef(e.target.value)} placeholder="act_123456789" className={inputClass} />
          </label>
          <label className={labelClass}>
            Facebook Page (for the ad creative)
            <select value={pageId} onChange={(e) => setPageId(e.target.value)} className={inputClass}>
              <option value="">Select a Page…</option>
              {(discovered?.pages ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name} · {p.id}</option>
              ))}
              {pageId && !(discovered?.pages ?? []).some((p) => p.id === pageId) ? <option value={pageId}>{pageId}</option> : null}
            </select>
          </label>
        </div>
        {discovered?.adAccounts?.length ? (
          <p className="mt-3 text-[12px] text-[#5C6875]">
            Found {discovered.adAccounts.length} ad account(s): {discovered.adAccounts.map((a) => a.name ? `${a.name} (${a.id})` : a.id).join(", ")}.
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void discover()} disabled={busy || !token.trim()} className={`${btnClass} border border-[#D4D5D9] text-[#282C3F] hover:border-brand-400`}>
            {busy ? <LoaderCircle className="animate-spin" size={14} /> : null} Find my accounts &amp; Pages
          </button>
          <button type="button" onClick={() => void connect()} disabled={busy || !token.trim() || !adAccountRef.trim()} className={`${btnClass} bg-brand-600 text-white hover:bg-brand-700`}>
            <Check size={14} /> Connect account
          </button>
        </div>

        <div className="mt-5 space-y-2">
          {accounts.length === 0 ? (
            <p className="rounded-lg bg-[#F5F5F6] px-3 py-3 text-[12.5px] text-[#5F636E]">No Meta account connected yet.</p>
          ) : (
            accounts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[#EAEAEC] px-3.5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#282C3F]">{a.displayName || a.label || a.adAccountRef}{a.isDefault ? " · default" : ""}</p>
                  <p className="text-[11.5px] text-[#5F636E]">
                    {a.adAccountRef}{a.pageName ? ` · Page: ${a.pageName}` : ""} · {a.connectionStatus}
                    {a.tokenStatus === "EXPIRING_SOON" || a.tokenStatus === "EXPIRED" ? ` · ⚠ Token ${a.tokenStatus === "EXPIRED" ? "expired" : "expires"} ${a.tokenExpiresAt ? a.tokenExpiresAt.slice(0, 10) : ""} — reconnect soon` : a.tokenExpiresAt ? ` · Token ends ${a.tokenExpiresAt.slice(0, 10)}` : ""}
                    {a.lastTestError ? ` · ${a.lastTestError}` : ""}
                  </p>
                </div>
                <button type="button" onClick={() => void testAccount(a.id)} disabled={busy} className={`${btnClass} border border-[#D4D5D9] text-[#282C3F]`}>Test</button>
                <button type="button" onClick={() => void disconnectAccount(a.id)} disabled={busy} className={`${btnClass} border border-[#FECDD3] text-[#BE123C]`}>
                  <Trash2 size={14} /> Disconnect
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-[#282C3F]">
          <Megaphone size={18} className="text-brand-600" /> 2 · Create a campaign for your product
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Product (optional)
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className={inputClass}>
              <option value="">No product — general store campaign</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} · {takaFromPaisa(p.pricePaisa)} · stock {p.stockOnHand}</option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Daily budget (৳)
            <input type="number" min={1} value={dailyTaka} onChange={(e) => setDailyTaka(e.target.value)} className={inputClass} />
          </label>
          <label className={labelClass}>
            Total spend cap (৳, optional)
            <input type="number" min={1} value={capTaka} onChange={(e) => setCapTaka(e.target.value)} placeholder="No limit" className={inputClass} />
          </label>
          <label className={labelClass}>
            Campaign name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Eid sale — Panjabi collection" className={inputClass} />
          </label>
          <label className={labelClass}>
            Headline (optional)
            <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Up to 30% off this week" className={inputClass} />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Ad text (primary text)
            <textarea value={primaryText} onChange={(e) => setPrimaryText(e.target.value)} rows={3} placeholder="Write the message shoppers will see on Facebook and Instagram…" className={inputClass} />
          </label>
        </div>
        <button type="button" onClick={() => void createCampaign()} disabled={busy || accounts.length === 0} className={`${btnClass} mt-4 bg-[#282C3F] text-white hover:bg-[#3A3F55]`}>
          {busy ? <LoaderCircle className="animate-spin" size={14} /> : null} Create campaign (paused at Meta)
        </button>
        {accounts.length === 0 ? <p className="mt-2 text-[12px] text-[#BE123C]">Connect a Meta account first.</p> : null}
      </section>

      <section className="rounded-2xl border border-[#EAEAEC] bg-white p-5">
        <h2 className="text-base font-extrabold text-[#282C3F]">3 · Your campaigns</h2>
        <p className="mt-1 text-[12.5px] text-[#5F636E]">Approved campaigns can go live. Spend always charges your own Meta ad account.</p>
        <div className="mt-4 space-y-2">
          {campaigns.length === 0 ? (
            <p className="rounded-lg bg-[#F5F5F6] px-3 py-3 text-[12.5px] text-[#5F636E]">No campaigns yet.</p>
          ) : (
            campaigns.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[#EAEAEC] px-3.5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#282C3F]">{c.name}</p>
                  <p className="text-[11.5px] text-[#5F636E]">
                    {c.productName ? `${c.productName} · ` : ""}{takaFromPaisa(c.dailyBudgetPaisa)}/day · {c.approvalStatus} · {c.status}
                    {c.spendCapPaisa ? ` · spent ${takaFromPaisa(c.lastSpendPaisa)} of ${takaFromPaisa(c.spendCapPaisa)} cap` : ` · spent ${takaFromPaisa(c.lastSpendPaisa)}`}
                    {c.capPausedAt ? " · ⛔ auto-paused at spend cap" : c.capWarnedAt ? " · ⚠ 80% of spend cap reached" : ""}
                    {c.roas != null ? ` · ROAS ${c.roas.toFixed(2)}x` : ""}
                    {c.syncFailCount >= 3 ? ` · ⚠ sync failed ${c.syncFailCount}x in a row — check your Meta token` : ""}
                    {c.lastSyncAt ? ` · synced ${c.lastSyncAt.slice(0, 16).replace("T", " ")}` : ""}
                    {c.reviewNote ? ` · ${c.reviewNote}` : ""}
                    {c.lastSyncError ? ` · ${c.lastSyncError}` : ""}
                  </p>
                  {c.spendCapPercent != null ? (
                    <div className="mt-1.5 h-1.5 w-48 max-w-full rounded-full bg-[#EAEAEC]" role="progressbar" aria-valuenow={Math.min(100, c.spendCapPercent)} aria-valuemin={0} aria-valuemax={100}>
                      <div className={`h-full rounded-full ${c.spendCapPercent >= 100 ? "bg-rose-600" : c.spendCapPercent >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, c.spendCapPercent)}%` }} />
                    </div>
                  ) : null}
                </div>
                {c.approvalStatus === "APPROVED" && c.status !== "ACTIVE" ? (
                  <button type="button" onClick={() => void campaignAction(c.id, "activate")} disabled={busy} className={`${btnClass} bg-emerald-600 text-white`}>Activate</button>
                ) : null}
                {c.status === "ACTIVE" ? (
                  <button type="button" onClick={() => void campaignAction(c.id, "pause")} disabled={busy} className={`${btnClass} border border-[#D4D5D9] text-[#282C3F]`}>Pause</button>
                ) : null}
                {c.metaCampaignId ? (
                  <button type="button" onClick={() => void campaignAction(c.id, "sync")} disabled={busy} className={`${btnClass} border border-[#D4D5D9] text-[#282C3F]`}>Sync insights</button>
                ) : null}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
