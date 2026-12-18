"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import Link from "next/link";
import {
  AlertCircle, Bell, Clock3, LoaderCircle, PackageCheck,
  RotateCcw, Save, ShoppingBag, Store, Timer,
} from "lucide-react";

type CapabilityStatus = "LIVE" | "PARTIAL" | "PLANNED" | "TARGET";
type Capability = {
  key: string; area: string; label: string; status: CapabilityStatus;
  summary: string; detail: string | null; updatedAt: string;
  verification?: { verified: boolean; reason: string };
};
type Payload = {
  capabilities: Capability[];
  groups: { area: string; items: Capability[] }[];
  payments: Capability[];
  supportSla: { priority: string; targetMinutes: number }[];
  launchPhases: { key: string; label: string; status: "PENDING" | "IN_PROGRESS" | "DONE"; detail: string | null }[];
  generatedAt: string;
  counts: {
    products: number; images: number; applications: number; returns: number;
    orders: number; notifications: number; sellers: number;
    outboxPending: number; outboxDeadLetter: number; oldestOutboxPendingSeconds: number;
    digitalReview: number;
  };
  auth: { smsOtpEnabled: boolean; smsProviderConfigured: boolean };
};

const statuses: CapabilityStatus[] = ["LIVE", "PARTIAL", "PLANNED", "TARGET"];
const statusLabel: Record<CapabilityStatus, string> = {
  LIVE: "Live", PARTIAL: "Partially live", PLANNED: "Planned", TARGET: "Target",
};
const statusTone: Record<CapabilityStatus, string> = {
  LIVE: "bg-[#EAF7F3] text-[#037A62]",
  PARTIAL: "bg-[#FFF4EC] text-[#B45A1B]",
  PLANNED: "bg-[#F5F5F6] text-[#535766]",
  TARGET: "bg-[#FFF0F4] text-[#C21E45]",
};
const queueCards = [
  { key: "products" as const, label: "Listings awaiting review", href: "/admin/products", icon: PackageCheck },
  { key: "applications" as const, label: "Seller applications", href: "/admin/seller-applications", icon: Store },
  { key: "returns" as const, label: "Returns to action", href: "/admin/returns", icon: RotateCcw },
  { key: "orders" as const, label: "Orders awaiting sellers", href: "/admin/orders", icon: ShoppingBag },
  { key: "notifications" as const, label: "Unread alerts", href: "/admin/notifications", icon: Bell },
  { key: "outboxPending" as const, label: "Queued outbox events", href: "/admin/platform", icon: Timer },
  { key: "outboxDeadLetter" as const, label: "Dead-letter events", href: "/admin/platform", icon: AlertCircle },
  { key: "digitalReview" as const, label: "Digital items in review", href: "/admin/digital", icon: PackageCheck },
];

export function AdminPlatform() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [smsBusy, setSmsBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { status: CapabilityStatus; summary: string }>>({});

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/admin/platform", { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/admin/login?next=/admin/platform"); return; }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to load platform policies.");
      setData(payload as Payload);
      setDrafts({});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load platform policies.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function toggleSms(enabled: boolean) {
    setSmsBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/platform/auth/sms", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to change the SMS setting.");
      toast(payload.message || (enabled ? "SMS OTP is on." : "SMS OTP is off."));
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to change the SMS setting.");
    } finally {
      setSmsBusy(false);
    }
  }

  function draftFor(capability: Capability) {
    return drafts[capability.key] ?? { status: capability.status, summary: capability.summary };
  }

  async function save(capability: Capability) {
    const draft = draftFor(capability);
    setBusy(capability.key); setError(""); try {
      const response = await fetch(`/api/admin/platform/capabilities/${encodeURIComponent(capability.key)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to save this policy.");
      toast(payload.message || "Platform policy updated.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save this policy.");
    } finally {
      setBusy("");
    }
  }

  if (loading) return <p className="py-24 text-center text-[12.5px] text-[#5F636E]">Loading platform readiness…</p>;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Platform</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">
            Readiness &amp; policies
          </h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-6 text-[#535766]">
            These rows drive the product page, checkout, Seller Centre and help-centre copy. “Live” rows are checked
            against the running configuration on every load: a payment, courier or digital method only counts as verified
            when its provider is actually configured in this environment, and the server refuses a LIVE claim without
            that evidence.
          </p>
        </div>
        <p className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[10px] font-bold uppercase tracking-[.08em] text-[#535766]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#03A685]" aria-hidden /> {data?.counts.sellers ?? 0} approved sellers
        </p>
      </header>

      {error ? <p role="alert" className="flex items-center gap-2 rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] p-3 text-[11.5px] text-[#B23A18]"><AlertCircle size={14} aria-hidden />{error}</p> : null}

      <section aria-label="Login and SMS verification" className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Login</p>
            <h2 className="mt-1 text-[16px] font-extrabold text-[#282C3F]">SMS OTP sign-in and verification</h2>
            <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766]">
              Turn this off to hide SMS code sign-in, SMS password reset and phone verification. Password sign-in still works, and checkout accepts a saved mobile number without an SMS code. Turn it on after the SMS provider credentials are added to the API server.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px]">
              <span className={`rounded-[4px] px-2 py-1 font-bold uppercase tracking-[.06em] ${data?.auth?.smsOtpEnabled ? "bg-[#EAF7F3] text-[#037A62]" : "bg-[#F5F5F6] text-[#535766]"}`}>
                SMS OTP: {data?.auth?.smsOtpEnabled ? "ON" : "OFF"}
              </span>
              <span className={`rounded-[4px] px-2 py-1 font-bold uppercase tracking-[.06em] ${data?.auth?.smsProviderConfigured ? "bg-[#EAF7F3] text-[#037A62]" : "bg-[#FFF6F3] text-[#B23A18]"}`}>
                Provider: {data?.auth?.smsProviderConfigured ? "Configured" : "Not configured"}
              </span>
            </div>
            {!data?.auth?.smsProviderConfigured ? (
              <p className="mt-2 text-[11px] leading-5 text-[#8A5A00]">
                Add <code>BULKSMSBD_API_KEY</code> and <code>BULKSMSBD_SENDER_ID</code> on the API server and deploy before turning SMS on.
              </p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={smsBusy || (!data?.auth?.smsOtpEnabled && !data?.auth?.smsProviderConfigured)}
            onClick={() => void toggleSms(!data?.auth?.smsOtpEnabled)}
            className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-[4px] px-4 text-[11px] font-bold uppercase tracking-[.06em] text-white transition disabled:cursor-not-allowed disabled:opacity-40 ${data?.auth?.smsOtpEnabled ? "bg-[#282C3F] hover:bg-[#3A3F55]" : "bg-[#D61C4E] hover:bg-[#C21847]"}`}
          >
            {smsBusy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null}
            {data?.auth?.smsOtpEnabled ? "Turn SMS off" : "Turn SMS on"}
          </button>
        </div>
      </section>

      <section aria-label="Live operational queues">
        <h2 className="text-[16px] font-extrabold text-[#282C3F]">Live operational queues</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {queueCards.map((card) => (
            <Link key={card.key} href={card.href} className="group rounded-[4px] border border-[#EAEAEC] bg-white p-4 transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,.07)]">
              <card.icon size={15} className="text-[#C21847]" aria-hidden />
              <p className="mt-2.5 text-[24px] font-extrabold leading-none text-[#282C3F]">{data?.counts[card.key] ?? 0}</p>
              <p className="mt-1.5 text-[10.5px] leading-4 text-[#535766]">{card.label}</p>
            </Link>
          ))}
        </div>
        {data && (data.counts.outboxDeadLetter > 0 || data.counts.oldestOutboxPendingSeconds > 900) ? (
          <p role="status" className="mt-3 flex items-start gap-2 rounded-[4px] border border-[#FFE2B8] bg-[#FFFBF2] p-3 text-[11.5px] leading-5 text-[#8A5A00]">
            <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
            {data.counts.outboxDeadLetter > 0
              ? `${data.counts.outboxDeadLetter} outbox event(s) are dead-lettered and will not retry until an operator replays them.`
              : `The oldest queued outbox event has waited ${Math.round(data.counts.oldestOutboxPendingSeconds / 60)} minutes. Check that the dispatcher is running.`}
          </p>
        ) : null}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
            <Store size={15} className="text-[#C21847]" aria-hidden /> Launch path
          </h2>
          <ol className="mt-4 space-y-3">
            {(data?.launchPhases ?? []).map((phase, index) => (
              <li key={phase.key} className="flex gap-3">
                <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-extrabold ${
                  phase.status === "DONE" ? "bg-[#03A685] text-white" : phase.status === "IN_PROGRESS" ? "bg-[#D61C4E] hover:bg-[#C21847] text-white" : "bg-[#F5F5F6] text-[#5F636E]"
                }`}>{index + 1}</span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-bold text-[#282C3F]">{phase.label}</span>
                    <span className={`rounded-[4px] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] ${
                      phase.status === "IN_PROGRESS" ? "bg-[#FFF0F4] text-[#C21E45]" : phase.status === "DONE" ? "bg-[#EAF7F3] text-[#037A62]" : "bg-[#F5F5F6] text-[#535766]"
                    }`}>{phase.status.replaceAll("_", " ")}</span>
                  </span>
                  {phase.detail ? <span className="mt-0.5 block text-[11px] leading-5 text-[#535766]">{phase.detail}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#282C3F]">
            <Clock3 size={15} className="text-[#C21847]" aria-hidden /> Support response targets
          </h2>
          <p className="mt-1 text-[11px] text-[#5F636E]">Goals, not staffed guarantees.</p>
          <dl className="mt-3 divide-y divide-[#EAEAEC]">
            {(data?.supportSla ?? []).map((target) => (
              <div key={target.priority} className="flex items-center justify-between gap-3 py-2.5 text-[12px]">
                <dt className="font-semibold text-[#535766]">{target.priority}</dt>
                <dd className="font-extrabold text-[#282C3F]">
                  {target.targetMinutes >= 60 ? `${target.targetMinutes / 60} hour${target.targetMinutes === 60 ? "" : "s"}` : `${target.targetMinutes} minutes`}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section aria-label="Capability ledger" className="space-y-6">
        {(data?.groups ?? []).map((group) => (
          <div key={group.area}>
            <h2 className="border-b border-[#EAEAEC] pb-2 text-[13px] font-bold uppercase tracking-[.06em] text-[#282C3F]">{group.area}</h2>
            <div className="mt-2 space-y-2">
              {group.items.map((rawCapability) => {
                const capability = data?.capabilities.find((item) => item.key === rawCapability.key) ?? rawCapability;
                const draft = draftFor(capability);
                const changed = draft.status !== capability.status || draft.summary !== capability.summary;
                const verification = capability.verification;
                return (
                  <article key={capability.key} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-[12.5px] font-extrabold text-[#282C3F]">{capability.label}</h3>
                        <p className="mt-0.5 font-mono text-[9.5px] text-[#5F636E]">{capability.key}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-[4px] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.06em] ${statusTone[capability.status]}`}>
                          {statusLabel[capability.status]}
                        </span>
                        <select
                          aria-label={`Status for ${capability.label}`}
                          value={draft.status}
                          onChange={(event) => setDrafts((current) => ({ ...current, [capability.key]: { ...draft, status: event.target.value as CapabilityStatus } }))}
                          className="h-8 rounded-[4px] border border-[#D4D5D9] bg-white px-2 text-[10.5px] font-semibold text-[#282C3F]"
                        >
                          {statuses.map((status) => <option key={status} value={status}>{statusLabel[status]}</option>)}
                        </select>
                      </div>
                    </div>
                    <label className="mt-2 block">
                      <span className="sr-only">Public summary for {capability.label}</span>
                      <textarea
                        value={draft.summary}
                        onChange={(event) => setDrafts((current) => ({ ...current, [capability.key]: { ...draft, summary: event.target.value } }))}
                        rows={2}
                        maxLength={500}
                        className="w-full resize-y rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[11.5px] leading-5 text-[#535766] outline-none focus:border-[#FF3F6C]"
                      />
                    </label>
                    {verification ? (
                      <p className={`mt-2 rounded-[4px] px-2.5 py-1.5 text-[10px] leading-4 ${verification.verified ? "bg-[#EAF7F3] text-[#037A62]" : "bg-[#FFF6F3] text-[#B23A18]"}`}>
                        {verification.verified ? "Code-backed check passed: " : "Code-backed check failed: "}{verification.reason}
                      </p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[9.5px] text-[#5F636E]">Updated {new Date(capability.updatedAt).toLocaleString("en-BD")}</p>
                      <button
                        type="button"
                        disabled={!changed || busy === capability.key}
                        onClick={() => void save(capability)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-3 text-[10px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {busy === capability.key ? <LoaderCircle size={12} className="animate-spin" aria-hidden /> : <Save size={12} aria-hidden />} Save
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <p className="rounded-[4px] border border-[#EAEAEC] bg-white px-4 py-3 text-[10.5px] leading-5 text-[#535766]">
        Every change is written to the Admin audit log with your session. Updating a status changes what customers and
        sellers are told; it does not by itself implement the feature.
      </p>
    </div>
  );
}
