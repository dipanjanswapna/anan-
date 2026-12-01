"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Flag,
  LoaderCircle,
  MessageSquareWarning,
  Package,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
  XCircle,
} from "lucide-react";
import { formatDateTime, prettyStatus } from "@/lib/format";

type ReportStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED";
type ModerationAction = "NONE" | "WARN" | "BLOCK_CHAT" | "SUSPEND";

type Stats = { open: number; underReview: number; resolved: number; blocked: number; reportsToday: number };

type ReportRow = {
  id: string;
  reason: string;
  details: string | null;
  status: ReportStatus;
  actionTaken: ModerationAction | null;
  resolutionNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: { id: string; name: string | null } | null;
  reporter: { id: string; name: string | null; role: string };
  reported: { id: string; name: string | null; role: string; chatBlockedAt: string | null; isActive: boolean };
  message: { id: string; body: string | null; type: string; createdAt: string } | null;
  conversation: {
    id: string;
    product: { id: string; nameEn: string; slug: string };
    seller: { storeName: string; storeSlug: string };
    buyer: { id: string; name: string | null };
  };
};

type ReportDetail = {
  report: {
    id: string;
    reason: string;
    details: string | null;
    status: ReportStatus;
    actionTaken: ModerationAction | null;
    resolutionNotes: string | null;
    createdAt: string;
    resolvedAt: string | null;
    resolvedBy: { id: string; name: string | null } | null;
    reporter: { id: string; name: string | null; role: string };
    reported: { id: string; name: string | null; role: string; chatBlockedAt: string | null; isActive: boolean };
    reportedMessageId: string | null;
  };
  conversation: {
    id: string;
    product: { id: string; nameEn: string; slug: string; pricePaisa: string; image: { url: string; altText: string | null } | null };
    order: { id: string; status: string; totalPaisa: string } | null;
    provider: string;
    buyer: { id: string; name: string | null };
  };
  messages: {
    id: string;
    sender: { id: string; name: string | null; role: string };
    type: string;
    body: string | null;
    createdAt: string;
    attachments: { id: string; fileName: string; mimeType: string; sizeBytes: number; kind: string; url: string }[];
    reported: boolean;
  }[];
  privacyNotice: string;
};

const reasonLabel = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
const statusLabel: Record<ReportStatus, string> = {
  OPEN: "Open",
  UNDER_REVIEW: "Under review",
  RESOLVED: "Resolved",
  DISMISSED: "Dismissed",
};
const statusTone: Record<ReportStatus, string> = {
  OPEN: "bg-[#FFF7F9] text-[#B4233C] border-[#FFD6DE]",
  UNDER_REVIEW: "bg-[#FFF8EC] text-[#B35C1E] border-[#F5DDBB]",
  RESOLVED: "bg-[#F2FBF7] text-[#087A65] border-[#C8EBDD]",
  DISMISSED: "bg-[#F5F5F6] text-[#535766] border-[#EAEAEC]",
};

export function AdminChatModeration() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [counts, setCounts] = useState<{ status: string; count: number }[]>([]);
  const [status, setStatus] = useState<"OPEN" | "UNDER_REVIEW" | "RESOLVED" | "ALL">("OPEN");
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [decision, setDecision] = useState<ReportStatus>("UNDER_REVIEW");
  const [action, setAction] = useState<ModerationAction>("NONE");
  const [notes, setNotes] = useState("");

  const request = useCallback(async (url: string, init?: RequestInit) => {
    const response = await fetch(url, { cache: "no-store", credentials: "same-origin", ...init });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) {
      window.location.assign("/admin/login?next=/admin/chat");
      throw new Error("Administrator sign-in required.");
    }
    if (!response.ok) throw new Error((payload as { message?: string }).message || "The moderation request failed.");
    return payload;
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [statsData, reportData] = await Promise.all([
        request("/api/admin/chat/stats") as Promise<Stats>,
        request(`/api/admin/chat/reports?status=${status}&limit=60`) as Promise<{ reports: ReportRow[]; counts: { status: string; count: number }[] }>,
      ]);
      setStats(statsData);
      setReports(reportData.reports ?? []);
      setCounts(reportData.counts ?? []);
      setError("");
      if (reportData.reports?.[0]) {
        setSelected((current) => current || reportData.reports[0].id);
      }
    } catch (cause) {
      if (!silent) setError(cause instanceof Error ? cause.message : "Unable to load chat moderation.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [request, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      return;
    }
    setLoadingDetail(true);
    try {
      const data = (await request(`/api/admin/chat/reports/${encodeURIComponent(id)}`)) as ReportDetail;
      setDetail(data);
      setDecision(data.report.status);
      setAction(data.report.actionTaken ?? "NONE");
      setNotes(data.report.resolutionNotes ?? "");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to open this report.");
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [request]);

  useEffect(() => {
    if (selected) void loadDetail(selected);
  }, [selected, loadDetail]);

  async function saveDecision() {
    if (!selected || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(`/api/admin/chat/reports/${encodeURIComponent(selected)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: decision, action, ...(notes.trim() ? { notes: notes.trim() } : {}) }),
      });
      setNotice("Moderation decision saved and written to the chat audit log.");
      await load(true);
      await loadDetail(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this decision.");
    } finally {
      setSaving(false);
    }
  }

  const openCount = counts.find((item) => item.status === "OPEN")?.count ?? stats?.open ?? 0;
  const reviewCount = counts.find((item) => item.status === "UNDER_REVIEW")?.count ?? stats?.underReview ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">Trust &amp; safety</p>
          <h1 className="mt-0.5 text-[22px] font-extrabold tracking-[-.03em] text-[#282C3F]">Chat moderation</h1>
          <p className="mt-1 max-w-[640px] text-[11.5px] leading-5 text-[#535766]">
            Review reported conversations only. Every opened report is audit-logged; moderators cannot browse private chats without a report.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C8EBDD] bg-[#F2FBF7] px-3 py-1.5 text-[10px] font-bold text-[#087A65]">
          <ShieldCheck size={12} aria-hidden /> Approved access · audited
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {[
          { label: "Open reports", value: openCount, icon: Flag, tone: "text-[#FF3F6C] bg-[#FFF0F4]" },
          { label: "Under review", value: reviewCount, icon: MessageSquareWarning, tone: "text-[#B35C1E] bg-[#FFF8EC]" },
          { label: "Resolved", value: stats?.resolved ?? 0, icon: CheckCircle2, tone: "text-[#087A65] bg-[#F2FBF7]" },
          { label: "Chat-restricted users", value: stats?.blocked ?? 0, icon: ShieldAlert, tone: "text-[#B4233C] bg-[#FFF7F9]" },
          { label: "Reports today", value: stats?.reportsToday ?? 0, icon: AlertTriangle, tone: "text-[#535766] bg-[#F5F5F6]" },
        ].map((item) => (
          <div key={item.label} className="rounded-[4px] border border-[#EAEAEC] bg-white p-3 shadow-[0_2px_8px_rgba(40,44,63,.03)]">
            <span className={`grid h-7 w-7 place-items-center rounded-[4px] ${item.tone}`}><item.icon size={14} aria-hidden /></span>
            <p className="mt-2 text-[20px] font-extrabold leading-none text-[#282C3F]">{item.value}</p>
            <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[.05em] text-[#94969F]">{item.label}</p>
          </div>
        ))}
      </div>

      {error ? <p role="alert" className="mt-3 rounded-[4px] border border-[#FFD6DE] bg-[#FFF7F9] px-3 py-2 text-[11px] font-semibold text-[#B4233C]">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 rounded-[4px] border border-[#C8EBDD] bg-[#F2FBF7] px-3 py-2 text-[11px] font-semibold text-[#087A65]">{notice}</p> : null}

      <div className="mt-4 grid min-h-[560px] gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white shadow-[0_4px_12px_rgba(40,44,63,.04)]">
          <div className="border-b border-[#EAEAEC] p-3">
            <div className="flex gap-1 rounded-[4px] bg-[#F5F5F6] p-1">
              {(["OPEN", "UNDER_REVIEW", "RESOLVED", "ALL"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => { setStatus(item); setSelected(""); setDetail(null); }}
                  className={`h-7 flex-1 rounded-[3px] text-[9px] font-bold uppercase tracking-[.04em] transition ${status === item ? "bg-white text-[#282C3F] shadow-sm" : "text-[#94969F] hover:text-[#535766]"}`}
                >
                  {item === "UNDER_REVIEW" ? "Review" : item === "ALL" ? "All" : statusLabel[item]}
                </button>
              ))}
            </div>
          </div>
          <div className="soft-scrollbar max-h-[520px] min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <div className="space-y-1 p-2">
                {[0, 1, 2, 3].map((key) => <div key={key} className="h-[90px] animate-pulse rounded-[4px] bg-[#F5F5F6]" />)}
              </div>
            ) : reports.length ? (
              reports.map((report) => (
                <button
                  key={report.id}
                  type="button"
                  onClick={() => setSelected(report.id)}
                  className={`relative block w-full border-b border-[#F2F2F4] px-3 py-3 text-left transition ${selected === report.id ? "bg-[#FFF0F4]" : "bg-white hover:bg-[#FAFAFB]"}`}
                >
                  {selected === report.id ? <span className="absolute inset-y-0 left-0 w-[3px] bg-[#FF3F6C]" aria-hidden /> : null}
                  <div className="flex items-start justify-between gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[8.5px] font-bold uppercase tracking-[.04em] ${statusTone[report.status]}`}>{statusLabel[report.status]}</span>
                    <span className="text-[9px] text-[#94969F]">{formatDateTime(report.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 flex items-center gap-1 text-[11.5px] font-bold text-[#282C3F]"><Flag size={11} className="text-[#FF3F6C]" aria-hidden /> {reasonLabel(report.reason)}</p>
                  <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-[#535766]">{report.message?.body || report.details || "Reported conversation"}</p>
                  <p className="mt-1.5 flex items-center gap-1 truncate text-[9.5px] text-[#94969F]">
                    <Store size={10} aria-hidden /> {report.conversation.seller.storeName}
                    <ArrowRight size={9} aria-hidden /> {report.reported.name || "Customer"}
                  </p>
                </button>
              ))
            ) : (
              <div className="px-5 py-12 text-center">
                <CheckCircle2 size={24} className="mx-auto text-[#03A685]" aria-hidden />
                <p className="mt-2 text-[12px] font-bold text-[#282C3F]">No reports in this queue</p>
                <p className="mt-1 text-[10.5px] text-[#94969F]">Safety reports from buyers and sellers will appear here.</p>
              </div>
            )}
          </div>
        </aside>

        <section className="min-h-0 overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white shadow-[0_4px_12px_rgba(40,44,63,.04)]">
          {selected && loadingDetail ? (
            <div className="flex min-h-[520px] items-center justify-center"><LoaderCircle size={24} className="animate-spin text-[#FF3F6C]" aria-hidden /></div>
          ) : detail ? (
            <div className="flex max-h-[calc(100dvh-270px)] min-h-[560px] flex-col">
              <div className="border-b border-[#EAEAEC] px-4 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[.14em] text-[#FF3F6C]"><ShieldAlert size={12} aria-hidden /> Reported conversation</p>
                    <h2 className="mt-1 text-[15px] font-extrabold text-[#282C3F]">{reasonLabel(detail.report.reason)}</h2>
                    <p className="mt-0.5 text-[10px] text-[#94969F]">Report {detail.report.id} · filed {formatDateTime(detail.report.createdAt)}</p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.04em] ${statusTone[detail.report.status]}`}>{statusLabel[detail.report.status]}</span>
                </div>
                <div className="mt-2 rounded-[4px] border border-[#F5DDBB] bg-[#FFF8EC] px-3 py-2 text-[10px] leading-4 text-[#8A4A12]">
                  {detail.privacyNotice}
                </div>
              </div>

              <div className="soft-scrollbar min-h-0 flex-1 overflow-y-auto">
                <div className="grid gap-2 border-b border-[#EAEAEC] px-4 py-3 sm:grid-cols-3">
                  <div>
                    <p className="text-[8.5px] font-bold uppercase tracking-[.1em] text-[#94969F]">Product</p>
                    <p className="mt-0.5 flex items-start gap-1 text-[10.5px] font-semibold text-[#282C3F]"><Package size={11} className="mt-0.5 shrink-0 text-[#FF3F6C]" aria-hidden /> {detail.conversation.product.nameEn}</p>
                  </div>
                  <div>
                    <p className="text-[8.5px] font-bold uppercase tracking-[.1em] text-[#94969F]">Seller</p>
                    <p className="mt-0.5 flex items-start gap-1 text-[10.5px] font-semibold text-[#282C3F]"><Store size={11} className="mt-0.5 shrink-0 text-[#FF3F6C]" aria-hidden /> {detail.conversation.provider}</p>
                  </div>
                  <div>
                    <p className="text-[8.5px] font-bold uppercase tracking-[.1em] text-[#94969F]">People</p>
                    <p className="mt-0.5 flex items-start gap-1 text-[10.5px] font-semibold text-[#282C3F]"><Users size={11} className="mt-0.5 shrink-0 text-[#FF3F6C]" aria-hidden /> {detail.report.reporter.name || "Buyer"} → {detail.report.reported.name || "Seller"}</p>
                  </div>
                </div>

                {detail.report.details ? (
                  <div className="border-b border-[#EAEAEC] px-4 py-3">
                    <p className="text-[8.5px] font-bold uppercase tracking-[.1em] text-[#94969F]">Reporter&apos;s note</p>
                    <p className="mt-1 whitespace-pre-wrap text-[10.5px] leading-5 text-[#535766]">{detail.report.details}</p>
                  </div>
                ) : null}

                <div className="space-y-2 px-4 py-4">
                  <p className="text-[8.5px] font-bold uppercase tracking-[.12em] text-[#94969F]">Conversation transcript · latest {detail.messages.length} messages</p>
                  {detail.messages.map((message) => (
                    <div key={message.id} className={`rounded-[4px] border px-3 py-2 ${message.reported ? "border-[#FFD6DE] bg-[#FFF7F9]" : "border-[#EAEAEC] bg-white"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <p className="text-[9.5px] font-bold text-[#282C3F]">
                          {message.sender.name || "ANAN user"} <span className="font-normal text-[#94969F]">· {message.sender.role.toLowerCase()}</span>
                          {message.reported ? <span className="ml-1.5 rounded-full bg-[#FF3F6C] px-1.5 py-0.5 text-[8px] font-bold uppercase text-white">Reported</span> : null}
                        </p>
                        <p className="text-[8.5px] text-[#94969F]">{formatDateTime(message.createdAt)}</p>
                      </div>
                      {message.body ? <p className={`mt-1 whitespace-pre-wrap text-[10.5px] leading-4 ${message.body ? "text-[#535766]" : "italic text-[#94969F]"}`}>{message.body}</p> : null}
                      {message.attachments.length ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {message.attachments.map((attachment) => (
                            <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-2 py-1 text-[9px] font-semibold text-[#535766] hover:border-[#D4D5D9]">
                              {attachment.kind === "IMAGE" ? <Package size={10} aria-hidden /> : <FileText size={10} aria-hidden />} {attachment.fileName}
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#EAEAEC] bg-[#FAFAFB] p-3.5">
                <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#94969F]">Moderation decision</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="field-label">Status</span>
                    <select value={decision} onChange={(event) => setDecision(event.target.value as ReportStatus)} className="field-input h-9 py-1.5 text-[11px]">
                      {(["OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"] as const).map((item) => <option key={item} value={item}>{statusLabel[item]}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="field-label">Action on reported user</span>
                    <select value={action} onChange={(event) => setAction(event.target.value as ModerationAction)} className="field-input h-9 py-1.5 text-[11px]">
                      <option value="NONE">No account action</option>
                      <option value="WARN">Record a warning</option>
                      <option value="BLOCK_CHAT">Restrict marketplace chat</option>
                      <option value="SUSPEND">Suspend account</option>
                    </select>
                  </label>
                </div>
                <label className="mt-2 block">
                  <span className="field-label">Internal notes</span>
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={2000} placeholder="What did you find and why is this the right decision?" className="field-input resize-none text-[11px]" />
                </label>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[9px] text-[#94969F]">Saving writes a ChatAuditLog entry with your admin id.</p>
                  <button type="button" onClick={() => void saveDecision()} disabled={saving} className="cta-primary h-9 px-4 text-[10.5px]">
                    {saving ? <LoaderCircle size={13} className="animate-spin" /> : <ShieldCheck size={13} />} {saving ? "Saving" : "Save decision"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid min-h-[560px] place-items-center px-6 text-center">
              <div>
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#FFF0F4] text-[#FF3F6C]"><MessageSquareWarning size={24} aria-hidden /></span>
                <h2 className="mt-3 text-[15px] font-extrabold text-[#282C3F]">Select a report to review</h2>
                <p className="mx-auto mt-1 max-w-[340px] text-[10.5px] leading-5 text-[#94969F]">
                  The conversation transcript opens only for a filed report. Each open is captured in the audit log for privacy accountability.
                </p>
                <div className="mx-auto mt-3 flex max-w-[330px] items-start gap-2 rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] px-3 py-2 text-left text-[9.5px] leading-4 text-[#535766]">
                  <XCircle size={13} className="mt-0.5 shrink-0 text-[#94969F]" aria-hidden />
                  Indiscriminate private-chat reading is not available in this console.
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-[9.5px] text-[#94969F]">
        <ShieldCheck size={11} aria-hidden /> Moderation policy: review only reported messages, record a reason, and use the least restrictive action that resolves the harm.
      </p>
      <p className="sr-only">{prettyStatus(status)} queue</p>
    </div>
  );
}
