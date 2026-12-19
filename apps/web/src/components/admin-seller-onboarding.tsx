"use client";

import { useEffect, useState } from "react";

type Settings = {
  enabled: boolean;
  phoneRequired: boolean;
  otpEnabled: boolean;
  emailVerificationRequired: boolean;
  manualApproval: boolean;
  waitingListEnabled: boolean;
  businessDocsRequired: boolean;
  autoApproval: boolean;
  maxPending: number;
  dailyLimit: number;
  weeklyLimit: number;
  monthlyLimit: number;
  perCategoryLimit: number;
  cooldownHours: number;
};

const boolFields: Array<{ key: keyof Settings; label: string }> = [
  { key: "enabled", label: "Seller onboarding enabled (master switch)" },
  { key: "phoneRequired", label: "Phone number required" },
  { key: "otpEnabled", label: "SMS OTP verification" },
  { key: "emailVerificationRequired", label: "Email verification required" },
  { key: "manualApproval", label: "Manual admin approval" },
  { key: "waitingListEnabled", label: "Waiting list enabled" },
  { key: "businessDocsRequired", label: "Business documents required" },
  { key: "autoApproval", label: "Automatic approval" },
];

const numFields: Array<{ key: keyof Settings; label: string }> = [
  { key: "maxPending", label: "Maximum pending applications" },
  { key: "dailyLimit", label: "Daily application limit" },
  { key: "weeklyLimit", label: "Weekly application limit" },
  { key: "monthlyLimit", label: "Monthly application limit" },
  { key: "perCategoryLimit", label: "Per-category limit" },
  { key: "cooldownHours", label: "Rejection cooldown (hours)" },
];

export function AdminSellerOnboarding() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const res = await fetch("/api/admin/seller-onboarding/settings", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load");
      setSettings(data.settings);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }
  useEffect(() => { void load(); }, []);

  async function save() {
    if (!settings) return;
    setBusy("save"); setMessage(""); setError("");
    try {
      const res = await fetch("/api/admin/seller-onboarding/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Save failed");
      setSettings(data.settings);
      setMessage("Settings saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy("");
    }
  }

  if (error && !settings) return <div className="p-6 text-red-700">{error}</div>;
  if (!settings) return <div className="p-6">Loading…</div>;

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <h1 className="text-[20px] font-bold text-[#282C3F]">Seller onboarding settings</h1>
        <p className="mt-1 text-[12px] text-[#5F636E]">Control seller application intake, verification and capacity.</p>
        {message && <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <section className="mt-6 space-y-3">
          {boolFields.map(f => (
            <label key={f.key} className="flex items-center justify-between gap-3 rounded-lg border border-[#EAEAEC] p-3">
              <span className="text-[13px] font-semibold text-[#282C3F]">{f.label}</span>
              <input
                type="checkbox"
                checked={Boolean(settings[f.key])}
                onChange={e => setSettings({ ...settings, [f.key]: e.target.checked } as Settings)}
              />
            </label>
          ))}
        </section>
        <section className="mt-6 grid gap-3 sm:grid-cols-2">
          {numFields.map(f => (
            <label key={f.key} className="block text-[12px] font-semibold text-[#535766]">
              {f.label}
              <input
                type="number"
                value={settings[f.key] as number}
                onChange={e => setSettings({ ...settings, [f.key]: Number(e.target.value) } as Settings)}
                className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-2.5 py-2 text-[13px]"
              />
            </label>
          ))}
        </section>
        <button
          type="button"
          onClick={save}
          disabled={busy === "save"}
          className="mt-6 rounded-[4px] bg-[#D61C4E] px-4 py-2 text-[12px] font-bold text-white disabled:opacity-50"
        >
          {busy === "save" ? "Saving…" : "Save settings"}
        </button>
      </div>
    </main>
  );
}
