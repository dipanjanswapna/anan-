"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Flag, RefreshCw, ShieldBan, XCircle } from "lucide-react";
import { toast } from "@/components/toast";
import { confirmAction } from "@/components/confirm-dialog";
import { SubmissionGuard, apiFailure, formatWhen } from "@/lib/courier-permissions-ui";

/**
 * Admin → Delivery → Seller pickup addresses.
 * Lists seller pickup addresses with verification state, usage count and
 * recent history. Admin decisions: verify, reject, flag, suspend.
 */

type Pickup = {
  id: string;
  sellerName: string;
  label: string;
  pickupType: string;
  businessName: string | null;
  contactName: string | null;
  phone: string | null;
  addressLine: string;
  area: string | null;
  upazila: string | null;
  district: string | null;
  division: string | null;
  postalCode: string | null;
  pickupDays: string[];
  startTime: string | null;
  endTime: string | null;
  isActive: boolean;
  isDefault: boolean;
  verificationStatus: string;
  verificationNote: string | null;
  verifiedAt: string | null;
  lastUsedAt: string | null;
  shipmentCount: number;
  audits: Array<{ id: string; action: string; actorRole: string; note: string | null; createdAt: string }>;
};

const STATUSES = ["", "PENDING", "VERIFIED", "REJECTED", "FLAGGED", "SUSPENDED", "UNVERIFIED"] as const;
const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";

function statusTone(status: string) {
  if (status === "VERIFIED") return "bg-emerald-50 text-emerald-700";
  if (status === "REJECTED" || status === "SUSPENDED") return "bg-rose-50 text-rose-700";
  if (status === "FLAGGED") return "bg-amber-50 text-amber-800";
  return "bg-[#F5F5F6] text-[#535766]";
}

export function AdminPickupReview() {
  const [rows, setRows] = useState<Pickup[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const guard = useRef(new SubmissionGuard());

  const load = useCallback(async () => {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    const response = await fetch(`/api/admin/delivery/pickup-addresses${query}`, { cache: "no-store" });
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
    setRows((payload as { pickups?: Pickup[] } | null)?.pickups ?? []);
  }, [status]);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load pickup addresses.");
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Live queue: pick up new seller submissions while the tab is visible.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 20_000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function decide(row: Pickup, decision: "VERIFY" | "REJECT" | "FLAG" | "SUSPEND") {
    let note = "";
    if (decision !== "VERIFY") {
      const reason = window.prompt(`${decision === "REJECT" ? "Reject" : decision === "FLAG" ? "Flag" : "Suspend"} reason for ${row.sellerName}`);
      if (!reason?.trim()) return;
      note = reason.trim();
    }
    const ok = await confirmAction({
      title: `${decision === "VERIFY" ? "Verify" : decision.charAt(0) + decision.slice(1).toLowerCase()} pickup address`,
      message: decision === "VERIFY" ? "Only verify after checking the pickup address against the seller documents." : "The seller sees this decision and the reason in their pickup list.",
      confirmLabel: decision === "VERIFY" ? "Verify" : "Confirm",
    });
    if (!ok) return;
    setBusy(row.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/delivery/pickup-addresses/${encodeURIComponent(row.id)}/review`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, note }),
      });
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
      toast((payload as { message?: string } | null)?.message ?? "Decision saved.");
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "That did not work.";
      setError(message);
      toast(message, "error");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Courier providers · Pickup</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <CheckCircle2 size={20} className="text-brand-600" aria-hidden /> Seller pickup addresses
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            Review seller pickup addresses. A rejected, flagged or suspended pickup cannot be used for a new booking. Every
            decision is kept in the pickup history and the Admin audit log.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by verification status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="h-9 rounded-[4px] border border-[#EAEAEC] bg-white px-2 text-[11.5px] text-[#282C3F]"
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value || "All statuses"}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading || Boolean(busy)}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#5e526d] disabled:opacity-50"
          >
            <RefreshCw size={13} aria-hidden /> Refresh
          </button>
        </div>
      </header>

      {forbidden ? (
        <p role="alert" className="rounded-[4px] border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-5 text-amber-900">
          Your Admin account cannot review pickup addresses. Ask an Super Admin or an Admin with the platform permission.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          {error}
        </p>
      ) : null}

      <section className={card}>
        {loading && !rows.length ? (
          <p className="text-[12px] text-[#535766]" role="status">Loading pickup addresses…</p>
        ) : rows.length ? (
          <ul className="divide-y divide-[#EAEAEC]">
            {rows.map((row) => (
              <li key={row.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-extrabold text-[#282C3F]">
                      {row.businessName || row.label || "Pickup"} · <span className="font-semibold text-[#535766]">{row.sellerName}</span>
                    </p>
                    <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">
                      {[row.addressLine, row.area, row.upazila, row.district, row.division, row.postalCode].filter(Boolean).join(", ")}
                    </p>
                    <p className="mt-1 text-[10.5px] text-[#8E99A5]">
                      {row.pickupType.replace(/_/g, " ").toLowerCase()} · {row.contactName || "No contact"} · {row.phone || "No phone"}
                      {row.pickupDays.length ? ` · ${row.pickupDays.join(", ")}` : ""}
                      {row.startTime || row.endTime ? ` · ${row.startTime ?? "?"}–${row.endTime ?? "?"}` : ""}
                      {" · "}{row.shipmentCount} shipment(s) · last used {formatWhen(row.lastUsedAt)}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusTone(row.verificationStatus)}`}>
                    {row.verificationStatus.toLowerCase()}
                  </span>
                </div>
                {row.verificationNote ? <p className="mt-2 text-[11px] text-[#535766]">Note: {row.verificationNote}</p> : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  {[
                    { decision: "VERIFY" as const, label: "Verify", icon: CheckCircle2 },
                    { decision: "REJECT" as const, label: "Reject", icon: XCircle },
                    { decision: "FLAG" as const, label: "Flag", icon: Flag },
                    { decision: "SUSPEND" as const, label: "Suspend", icon: ShieldBan },
                  ].map((action) => (
                    <button
                      key={action.decision}
                      type="button"
                      disabled={Boolean(busy) || row.verificationStatus === (action.decision === "VERIFY" ? "VERIFIED" : action.decision === "REJECT" ? "REJECTED" : action.decision === "FLAG" ? "FLAGGED" : "SUSPENDED")}
                      onClick={() => void decide(row, action.decision)}
                      className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2.5 text-[10.5px] font-bold text-[#5e526d] disabled:opacity-40"
                    >
                      <action.icon size={12} aria-hidden /> {action.label}
                    </button>
                  ))}
                </div>
                {row.audits.length ? (
                  <ul className="mt-2 space-y-1 text-[10.5px] text-[#8E99A5]">
                    {row.audits.map((audit) => (
                      <li key={audit.id}>{audit.action.toLowerCase()} · {audit.actorRole.toLowerCase()} · {formatWhen(audit.createdAt)}{audit.note ? ` · ${audit.note}` : ""}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-8 text-center text-[12px] text-[#535766]">
            No pickup address matches this filter.
          </p>
        )}
      </section>
    </div>
  );
}
