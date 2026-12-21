"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { LoaderCircle } from "lucide-react";
import { ProductReviewTabs } from "@/components/product-review-tabs";

type Settings = { reviewRequired: boolean; autoPublish: boolean; selfApprovalPrevention: boolean; bulkApprovalEnabled: boolean; defaultReviewerUserId: string | null };

export function AdminReviewSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/products/settings/review", { cache: "no-store" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Failed to load settings.");
      setSettings(payload as Settings);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to load settings.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function save(patch: Partial<Settings>) {
    if (!settings) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/products/settings/review", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...settings, ...patch }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "Failed to save.");
      setSettings(payload as Settings);
      toast("Review settings saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to save.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="py-20 text-center text-sm text-[#535766]">Loading settings…</p>;
  if (!settings) return <p className="py-20 text-center text-sm text-red-700">{error || "Settings unavailable."}</p>;

  return (
    <div className="max-w-2xl space-y-4">
      <header>
        <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
        <h1 className="mt-1.5 text-[26px] font-extrabold text-[#282C3F]">Review settings</h1>
        <p className="mt-1 text-[12.5px] text-[#535766]">Control the product review policy. Auto-publish still requires full validation and approval.</p>
      </header>
      <div className="mt-4">
        <ProductReviewTabs />
      </div>
      {error && <p role="alert" className="rounded-[4px] bg-red-50 p-3 text-xs text-red-700">{error}</p>}
      <div className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-semibold text-[#282C3F]">Product review required</span>
          <input type="checkbox" checked={settings.reviewRequired} disabled={busy} onChange={(e) => void save({ reviewRequired: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-semibold text-[#282C3F]">Auto-publish after approval</span>
          <input type="checkbox" checked={settings.autoPublish} disabled={busy} onChange={(e) => void save({ autoPublish: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-semibold text-[#282C3F]">Bulk approval enabled</span>
          <input type="checkbox" checked={settings.bulkApprovalEnabled} disabled={busy} onChange={(e) => void save({ bulkApprovalEnabled: e.target.checked })} />
        </label>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-semibold text-[#282C3F]">Self-approval prevention</span>
          <span className="text-[11px] font-bold text-[#2F8A5B]">Always on</span>
        </div>
        <div>
          <label className="field-label">Default reviewer user id
            <input value={settings.defaultReviewerUserId ?? ""} disabled={busy} onChange={(e) => setSettings({ ...settings, defaultReviewerUserId: e.target.value || null })} className="field-input" />
          </label>
          <button disabled={busy} onClick={() => void save({ defaultReviewerUserId: settings.defaultReviewerUserId })} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
            {busy ? <LoaderCircle size={13} className="animate-spin" /> : null} Save default reviewer
          </button>
        </div>
      </div>
    </div>
  );
}