"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ClipboardCheck, LoaderCircle, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { toast } from "@/components/toast";
import {
  MIN_REASON_LENGTH,
  QUEUE_LABELS,
  QUEUE_STATUSES,
  REVIEW_ACTION_LABELS,
  SubmissionGuard,
  apiFailure,
  availableReviewActions,
  confirmationText,
  formatWhen,
  isCorrectionRequested,
  maskIdentifier,
  matchesQueue,
  paginate,
  parseAccountsPayload,
  providerLabel,
  queueCounts,
  reasonHint,
  reviewBody,
  reviewRequiresReason,
  savedFieldSummary,
  validateReview,
  type AccountsPayload,
  type QueueStatus,
  type ReviewAction,
  type SellerCourierAccountRow,
} from "@/lib/courier-permissions-ui";

/**
 * Admin → Delivery management → Seller account approvals.
 *
 * Reads `GET /api/admin/delivery/seller-accounts` and writes
 * `POST /api/admin/delivery/seller-accounts/:id/review` through the Admin
 * proxy. A review always shows what it will do first, asks for a reason when
 * the backend requires one, and keeps one request per account in flight. The
 * page never sends an account type, a seller id from a hidden field, or a
 * credential value: the account id in the URL is the only target.
 */

const PAGE_SIZE = 10;

const statusTone: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-800",
  APPROVED: "bg-emerald-50 text-emerald-700",
  REJECTED: "bg-rose-50 text-rose-700",
  SUSPENDED: "bg-[#F5F5F6] text-[#535766]",
};

function StatusBadge({ row }: { row: SellerCourierAccountRow }) {
  if (isCorrectionRequested(row)) {
    return <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800">Correction requested</span>;
  }
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusTone[row.approvalStatus] ?? "bg-[#F5F5F6] text-[#535766]"}`}>
      {row.approvalStatus.charAt(0) + row.approvalStatus.slice(1).toLowerCase()}
    </span>
  );
}

function ReviewDialog({
  row,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  row: SellerCourierAccountRow;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (action: ReviewAction, reason: string) => void;
}) {
  const actions = availableReviewActions(row.approvalStatus);
  const [action, setAction] = useState<ReviewAction | "">(actions[0] ?? "");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [localError, setLocalError] = useState("");
  const firstField = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function next() {
    if (!action) return;
    const check = validateReview(action, reason);
    if (!check.ok) {
      setLocalError(check.message);
      return;
    }
    setLocalError("");
    setConfirming(true);
  }

  const message = localError || error;

  return (
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/50 p-3 sm:items-center" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-dialog-title"
        className="w-full max-w-[480px] rounded-[6px] bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Review courier account</p>
            <h2 id="review-dialog-title" className="mt-1 text-[15px] font-extrabold text-[#282C3F]">
              {row.storeName} · {providerLabel(row.provider)}
            </h2>
            <p className="mt-0.5 text-[11px] text-[#535766]">
              Seller {maskIdentifier(row.sellerId)} · Account {maskIdentifier(row.id)}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close review dialog" className="rounded p-1 text-[#535766] hover:bg-[#F5F5F6]">
            <X size={16} aria-hidden />
          </button>
        </div>

        {message ? (
          <p role="alert" className="mt-3 rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">
            {message}
          </p>
        ) : null}

        {!confirming ? (
          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="block text-[10.5px] font-bold text-[#5e526d]">Action</span>
              <select
                ref={firstField}
                value={action}
                onChange={(event) => {
                  setAction(event.target.value as ReviewAction);
                  setLocalError("");
                }}
                className="mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
              >
                {actions.map((item) => (
                  <option key={item} value={item}>
                    {REVIEW_ACTION_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            {action ? (
              <label className="block">
                <span className="block text-[10.5px] font-bold text-[#5e526d]">
                  Reason{reviewRequiresReason(action) ? ` (required, at least ${MIN_REASON_LENGTH} characters)` : " (optional)"}
                </span>
                <textarea
                  value={reason}
                  maxLength={500}
                  rows={3}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setLocalError("");
                  }}
                  className="mt-1 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 py-2 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
                  placeholder="What should the seller know?"
                />
                <span className="mt-1 block text-[10.5px] leading-4 text-[#8E99A5]">{reasonHint(action)}</span>
              </label>
            ) : (
              <p className="text-[11.5px] text-[#535766]">
                This account has no review action for its current status.
              </p>
            )}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={onClose} className="h-10 flex-1 rounded-[4px] border border-[#E4E5E9] text-[12px] font-bold text-[#535766]">
                Cancel
              </button>
              <button
                type="button"
                disabled={!action}
                onClick={next}
                className="h-10 flex-1 rounded-[4px] bg-[#282C3F] text-[12px] font-extrabold text-white disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="rounded-[4px] border border-[#EAEAEC] bg-[#fcfbfe] px-3 py-3 text-[12px] leading-5 text-[#282C3F]">
              <p className="font-extrabold">{action ? REVIEW_ACTION_LABELS[action] : ""}</p>
              <p className="mt-1">{action ? confirmationText(action, row) : ""}</p>
              {reason.trim() ? <p className="mt-2 text-[#535766]">Reason: “{reason.trim()}”</p> : null}
            </div>
            <p className="text-[10.5px] leading-4 text-[#8E99A5]">
              The decision and the reason are written to the review history and the Admin audit log.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="h-10 flex-1 rounded-[4px] border border-[#E4E5E9] text-[12px] font-bold text-[#535766] disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy || !action}
                onClick={() => action && onSubmit(action, reason)}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[4px] bg-[#D61C4E] text-[12px] font-extrabold text-white hover:bg-[#C21847] disabled:opacity-60"
              >
                {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <CheckCircle2 size={13} aria-hidden />}
                {busy ? "Saving…" : "Confirm review"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DetailDrawer({ row, onClose, onReview }: { row: SellerCourierAccountRow; onClose: () => void; onReview: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[125] flex justify-end bg-black/40" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-detail-title"
        className="flex h-full w-full max-w-[440px] flex-col overflow-y-auto bg-white shadow-2xl"
      >
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-[#EAEAEC] bg-white px-4 py-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Seller courier account</p>
            <h2 id="account-detail-title" className="mt-0.5 text-[15px] font-extrabold text-[#282C3F]">
              {row.storeName}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close account details" className="rounded p-1 text-[#535766] hover:bg-[#F5F5F6]">
            <X size={16} aria-hidden />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4 text-[12px] leading-5 text-[#282C3F]">
          <dl className="grid gap-2 sm:grid-cols-2">
            {[
              ["Seller", row.storeName],
              ["Seller ID", maskIdentifier(row.sellerId)],
              ["Provider", providerLabel(row.provider)],
              ["Account", row.label || providerLabel(row.provider)],
              ["Account ID", maskIdentifier(row.id)],
              ["Connection", row.connectionStatus],
              ["Approval", isCorrectionRequested(row) ? "Pending (correction requested)" : row.approvalStatus],
              ["Submitted", formatWhen(row.submittedAt)],
              ["Last reviewed", formatWhen(row.lastReviewedAt)],
              ["Reviewer", row.reviewerName ?? "Not recorded"],
              ["Parcels booked", String(row.shipmentCount)],
            ].map(([title, value]) => (
              <div key={title} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-2">
                <dt className="text-[10px] font-bold uppercase tracking-[.06em] text-[#5e526d]">{title}</dt>
                <dd className="mt-0.5 font-semibold break-words">{value}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h3 className="text-[11px] font-extrabold uppercase tracking-[.1em] text-[#5e526d]">Saved credential fields</h3>
            <p className="mt-1 text-[11.5px] text-[#535766]">{savedFieldSummary(row.configuredFields)}</p>
            <p className="mt-1 text-[10.5px] text-[#8E99A5]">
              Only field names are stored here. ANAN never sends a key, token or password to the browser.
            </p>
          </section>

          <section>
            <h3 className="text-[11px] font-extrabold uppercase tracking-[.1em] text-[#5e526d]">Last connection test</h3>
            {row.lastTestedAt ? (
              <p className="mt-1 text-[11.5px] text-[#535766]">
                {formatWhen(row.lastTestedAt)} · {row.connectionStatus}
                {row.lastTestError ? <span className="mt-1 block text-rose-700">{row.lastTestError}</span> : null}
              </p>
            ) : (
              <p className="mt-1 text-[11.5px] text-[#535766]">No connection test recorded.</p>
            )}
          </section>

          <section>
            <h3 className="text-[11px] font-extrabold uppercase tracking-[.1em] text-[#5e526d]">Pickup location</h3>
            {row.pickup ? (
              <p className="mt-1 text-[11.5px] text-[#535766]">
                {[row.pickup.label, row.pickup.addressLine, row.pickup.area, row.pickup.district, row.pickup.division]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            ) : (
              <p className="mt-1 text-[11.5px] text-[#535766]">The seller has not saved a pickup address.</p>
            )}
          </section>

          <section>
            <h3 className="text-[11px] font-extrabold uppercase tracking-[.1em] text-[#5e526d]">Review history</h3>
            {row.history.length ? (
              <ol className="mt-1.5 space-y-2">
                {row.history.map((entry) => (
                  <li key={entry.id} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-2">
                    <p className="flex flex-wrap items-center justify-between gap-1 text-[11.5px] font-bold">
                      <span>{entry.action.replace(/_/g, " ").toLowerCase()}</span>
                      <span className="text-[10px] font-semibold text-[#5e526d]">{formatWhen(entry.createdAt)}</span>
                    </p>
                    <p className="text-[10.5px] text-[#8E99A5]">
                      {entry.actorRole.toLowerCase()}
                      {entry.actorName ? ` · ${entry.actorName}` : ""}
                    </p>
                    {entry.note ? <p className="mt-1 text-[11px] text-[#535766]">{entry.note}</p> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-[11.5px] text-[#535766]">No review yet.</p>
            )}
          </section>

          <button
            type="button"
            onClick={onReview}
            className="h-10 w-full rounded-[4px] bg-[#282C3F] text-[12px] font-extrabold text-white"
          >
            Review this account
          </button>
        </div>
      </div>
    </div>
  );
}

export function AdminCourierApprovals() {
  const [data, setData] = useState<AccountsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [status, setStatus] = useState<QueueStatus>("ALL");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reviewRow, setReviewRow] = useState<SellerCourierAccountRow | null>(null);
  const [detailRow, setDetailRow] = useState<SellerCourierAccountRow | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const guard = useRef(new SubmissionGuard());

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/delivery/seller-accounts", { cache: "no-store" });
    const payload = await response.json().catch(() => null);
    if (response.status === 401) {
      window.location.assign("/admin/login");
      return;
    }
    if (!response.ok) {
      const failure = apiFailure(response.status, payload);
      setForbidden(failure.kind === "forbidden");
      throw new Error(failure.message);
    }
    setForbidden(false);
    setData(parseAccountsPayload(payload));
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load seller courier accounts.");
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rows = data?.accounts ?? [];
  const counts = useMemo(() => queueCounts(rows), [rows]);
  const filtered = useMemo(() => rows.filter((row) => matchesQueue(row, { status, q: query })), [rows, status, query]);
  const view = paginate(filtered, page, PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [status, query]);

  async function submitReview(row: SellerCourierAccountRow, action: ReviewAction, reason: string) {
    const key = `review:${row.id}`;
    if (!guard.current.start(key)) return;
    setReviewBusy(true);
    setReviewError("");
    try {
      const response = await fetch(`/api/admin/delivery/seller-accounts/${encodeURIComponent(row.id)}/review`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(reviewBody(action, reason)),
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 401) {
        window.location.assign("/admin/login");
        return;
      }
      if (!response.ok) {
        const failure = apiFailure(response.status, payload);
        setReviewError(failure.message);
        return;
      }
      toast((payload as { message?: string } | null)?.message ?? "Review saved.");
      setReviewRow(null);
      setDetailRow(null);
      await load();
    } catch {
      setReviewError(apiFailure(0, null).message);
    } finally {
      guard.current.finish(key);
      setReviewBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Delivery management</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <ClipboardCheck size={20} className="text-brand-600" aria-hidden /> Seller account approvals
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            Review the courier accounts sellers submitted. Approving lets the account book when the policy allows it.
            Rejecting, suspending or asking for a correction needs a reason, and the reason stays in the history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#5e526d] disabled:opacity-50"
        >
          <RefreshCw size={13} aria-hidden /> Refresh
        </button>
      </header>

      {forbidden ? (
        <p role="alert" className="flex items-start gap-2 rounded-[4px] border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-5 text-amber-900">
          <ShieldAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
          Your Admin account cannot review seller courier accounts. Ask a Super Admin or an Admin with the platform
          permission.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          {error}
        </p>
      ) : null}

      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by approval status">
            {QUEUE_STATUSES.map((key) => {
              const active = status === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatus(key)}
                  className={`rounded-full px-3 py-1.5 text-[11.5px] font-bold transition ${
                    active ? "bg-[#282C3F] text-white" : "bg-[#F5F5F6] text-[#5e526d] hover:bg-[#ECECEE]"
                  }`}
                >
                  {QUEUE_LABELS[key]}
                  {data ? <span className={`ml-1.5 ${active ? "text-white/70" : "text-[#8E99A5]"}`}>{counts[key]}</span> : null}
                </button>
              );
            })}
          </div>
          <label className="ml-auto flex min-w-[220px] flex-1 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-2.5 sm:max-w-[320px]">
            <Search size={13} className="text-[#8E99A5]" aria-hidden />
            <span className="sr-only">Search seller name, seller id or provider</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Seller name, seller ID or provider"
              className="h-9 w-full bg-transparent text-[12px] text-[#282C3F] outline-none"
            />
          </label>
        </div>
        {data ? (
          <p className="mt-2 text-[10.5px] text-[#8E99A5]">
            {data.pendingCount} waiting for review · {filtered.length} shown of {rows.length} loaded
            {rows.length >= 200 ? " (the queue shows the newest 200 accounts)" : ""}
          </p>
        ) : null}
      </section>

      {loading && !data ? (
        <div className="space-y-2" role="status" aria-label="Loading seller courier accounts">
          {[0, 1, 2, 3, 4].map((key) => (
            <div key={key} className="h-[56px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
          ))}
          <span className="sr-only">Loading seller courier accounts…</span>
        </div>
      ) : null}

      {data && !rows.length ? (
        <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white px-4 py-10 text-center text-[12px] text-[#535766]">
          No seller has submitted a courier account yet.
        </p>
      ) : null}

      {data && rows.length > 0 && !filtered.length ? (
        <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white px-4 py-10 text-center text-[12px] text-[#535766]">
          No account matches this filter. Clear the search or choose another tab.
        </p>
      ) : null}

      {view.rows.length ? (
        <div className="overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
          <table className="w-full min-w-[860px] text-left text-[12px]">
            <caption className="sr-only">Seller courier accounts waiting for or holding an Admin decision</caption>
            <thead>
              <tr className="bg-[#FCFBFC] text-[10px] uppercase tracking-[.08em] text-[#5e526d]">
                <th scope="col" className="px-3 py-2.5">Seller</th>
                <th scope="col" className="px-3 py-2.5">Provider</th>
                <th scope="col" className="px-3 py-2.5">Connection</th>
                <th scope="col" className="px-3 py-2.5">Approval</th>
                <th scope="col" className="px-3 py-2.5">Submitted</th>
                <th scope="col" className="px-3 py-2.5">Last reviewed</th>
                <th scope="col" className="px-3 py-2.5">Pickup</th>
                <th scope="col" className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.id} className="border-t border-[#EAEAEC] align-top">
                  <td className="px-3 py-3">
                    <p className="font-extrabold text-[#282C3F]">{row.storeName}</p>
                    <p className="text-[10.5px] text-[#8E99A5]">Seller {maskIdentifier(row.sellerId)}</p>
                  </td>
                  <td className="px-3 py-3 font-semibold">{providerLabel(row.provider)}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.connectionStatus === "CONNECTED" ? "bg-emerald-50 text-emerald-700" : row.connectionStatus === "FAILED" ? "bg-rose-50 text-rose-700" : "bg-[#F5F5F6] text-[#535766]"}`}>
                      {row.connectionStatus.toLowerCase()}
                    </span>
                  </td>
                  <td className="px-3 py-3"><StatusBadge row={row} /></td>
                  <td className="px-3 py-3 text-[11px] text-[#535766]">{formatWhen(row.submittedAt)}</td>
                  <td className="px-3 py-3 text-[11px] text-[#535766]">
                    {formatWhen(row.lastReviewedAt)}
                    {row.reviewerName ? <span className="mt-0.5 block text-[10px] text-[#8E99A5]">{row.reviewerName}</span> : null}
                  </td>
                  <td className="px-3 py-3 text-[11px] text-[#535766]">
                    {row.pickup ? [row.pickup.label || row.pickup.addressLine, row.pickup.district].filter(Boolean).join(" · ") : "—"}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="h-8 rounded-[4px] border border-[#EAEAEC] px-2.5 text-[11px] font-bold text-[#535766]"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        disabled={!availableReviewActions(row.approvalStatus).length}
                        onClick={() => {
                          setReviewError("");
                          setReviewRow(row);
                        }}
                        className="h-8 rounded-[4px] bg-[#282C3F] px-2.5 text-[11px] font-bold text-white disabled:opacity-40"
                      >
                        Review
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {view.pages > 1 ? (
        <nav aria-label="Approval queue pages" className="flex items-center justify-between gap-2 text-[11.5px] text-[#535766]">
          <button
            type="button"
            onClick={() => setPage(view.page - 1)}
            disabled={view.page <= 1}
            className="h-8 rounded-[4px] border border-[#EAEAEC] bg-white px-3 font-bold disabled:opacity-40"
          >
            Previous
          </button>
          <span>
            Page {view.page} of {view.pages}
          </span>
          <button
            type="button"
            onClick={() => setPage(view.page + 1)}
            disabled={view.page >= view.pages}
            className="h-8 rounded-[4px] border border-[#EAEAEC] bg-white px-3 font-bold disabled:opacity-40"
          >
            Next
          </button>
        </nav>
      ) : null}

      {detailRow ? (
        <DetailDrawer
          row={detailRow}
          onClose={() => setDetailRow(null)}
          onReview={() => {
            setReviewError("");
            setReviewRow(detailRow);
          }}
        />
      ) : null}

      {reviewRow ? (
        <ReviewDialog
          row={reviewRow}
          busy={reviewBusy}
          error={reviewError}
          onClose={() => {
            if (reviewBusy) return;
            setReviewRow(null);
            setReviewError("");
          }}
          onSubmit={(action, reason) => void submitReview(reviewRow, action, reason)}
        />
      ) : null}
    </div>
  );
}
