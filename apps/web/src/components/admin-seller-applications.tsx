"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock3, LoaderCircle, MoreHorizontal, ShieldCheck, XCircle } from "lucide-react";
import { DetailsDrawer } from "@/components/ui/details-drawer";

type Application = {
  id: string; storeSlug: string; contactName: string; email: string; phone: string; storeName: string;
  businessType: string; message: string | null; status: string; createdAt: string;
  reviewNotes: string | null;
};
const statuses = ["PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED"];
type ReviewAction = "UNDER_REVIEW" | "APPROVED" | "REJECTED";

function statusClass(value: string) {
  if (value === "APPROVED") return "compact-badge is-ok";
  if (value === "REJECTED") return "compact-badge is-danger";
  if (value === "UNDER_REVIEW") return "compact-badge is-info";
  return "compact-badge is-warn";
}
function statusLabel(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function AdminSellerApplications() {
  const [status, setStatus] = useState("PENDING");
  const [items, setItems] = useState<Application[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; top: number; right: number } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const selected = items.find((item) => item.id === selectedId) ?? null;

  async function load(nextStatus = status) {
    const r = await fetch(`/api/admin/seller-applications?status=${nextStatus}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.message || "Unable to load applications.");
    setItems(d.applications || []);
  }

  useEffect(() => {
    setLoading(true);
    setSelectedId(null);
    setMenu(null);
    setError("");
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load applications.")).finally(() => setLoading(false));
  }, [status]);

  async function review(id: string, action: ReviewAction) {
    setBusy(id); setError(""); setMenu(null);
    try {
      const r = await fetch(`/api/admin/seller-applications/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, notes: notes[id] || undefined }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Review action failed.");
      setSelectedId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review action failed.");
    } finally {
      setBusy("");
    }
  }

  function openMenu(event: React.MouseEvent<HTMLButtonElement>, id: string) {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu((current) => (current?.id === id ? null : { id, top: rect.bottom + 4, right: window.innerWidth - rect.right }));
  }

  function setNote(id: string, value: string) {
    setNotes((current) => ({ ...current, [id]: value }));
  }

  function actionButtons(app: Application, compact = false) {
    const disabled = busy === app.id;
    return (
      <>
        {app.status === "PENDING" && (
          <button type="button" disabled={disabled} onClick={() => void review(app.id, "UNDER_REVIEW")} className="compact-btn">
            <Clock3 size={13} aria-hidden /> Mark reviewing
          </button>
        )}
        {app.status !== "APPROVED" && app.status !== "REJECTED" && (
          <>
            <button type="button" disabled={disabled} onClick={() => void review(app.id, "REJECTED")} className="compact-btn compact-btn-danger">
              <XCircle size={13} aria-hidden /> Reject
            </button>
            <button type="button" disabled={disabled} onClick={() => void review(app.id, "APPROVED")} className={`compact-btn compact-btn-primary${compact ? "" : " ml-auto"}`}>
              {disabled ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <CheckCircle2 size={13} aria-hidden />} Approve &amp; create seller
            </button>
          </>
        )}
      </>
    );
  }

  const menuApp = menu ? items.find((item) => item.id === menu.id) ?? null : null;

  return (
    <div className="compact-page">
      <header className="compact-header">
        <div>
          <span className="compact-eyebrow">ANAN Admin Console</span>
          <h1 className="compact-title">Seller applications</h1>
          <p className="compact-sub">Review applicants and provision approved seller accounts.</p>
        </div>
      </header>

      <div className="compact-toolbar mt-3">
        <div role="tablist" aria-label="Application status" className="compact-tabs">
          {statuses.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={status === s} onClick={() => setStatus(s)} className="compact-tab">
              {statusLabel(s)}
            </button>
          ))}
        </div>
        <span className="text-[11.5px] text-[#5F636E]">{loading ? "Loading…" : `${items.length} ${items.length === 1 ? "application" : "applications"}`}</span>
      </div>

      {error && (
        <p role="alert" className="mt-3 flex items-center gap-2 rounded-[4px] bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
          <AlertCircle size={15} aria-hidden /> {error}
        </p>
      )}

      <section className="compact-card mt-3 overflow-hidden">
        {loading ? (
          <p className="compact-empty">Loading applications…</p>
        ) : !items.length ? (
          <p className="compact-empty">No applications in this queue.</p>
        ) : (
          <>
            {/* Desktop / tablet: compact table */}
            <div className="compact-table-wrap hidden md:block">
              <table className="compact-table">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Email</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((app) => (
                    <tr key={app.id} data-clickable onClick={() => setSelectedId(app.id)}>
                      <td>
                        <p className="compact-row-title truncate">{app.storeName}</p>
                        <p className="compact-row-sub truncate">{app.contactName} · {app.businessType}</p>
                      </td>
                      <td className="max-w-[220px] truncate">{app.email}</td>
                      <td className="whitespace-nowrap">{formatDate(app.createdAt)}</td>
                      <td><span className={statusClass(app.status)}>{statusLabel(app.status)}</span></td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" className="compact-btn" onClick={(event) => { event.stopPropagation(); setSelectedId(app.id); }}>
                            View details
                          </button>
                          <button
                            type="button"
                            className="compact-btn compact-btn-ghost h-8 w-8 px-0"
                            aria-label={`More actions for ${app.storeName}`}
                            aria-haspopup="menu"
                            aria-expanded={menu?.id === app.id}
                            disabled={busy === app.id}
                            onClick={(event) => openMenu(event, app.id)}
                          >
                            <MoreHorizontal size={15} aria-hidden />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile: compact list rows, details open full screen */}
            <div className="compact-mobile-list md:hidden">
              {items.map((app) => (
                <button key={app.id} type="button" className="compact-mobile-row" onClick={() => setSelectedId(app.id)}>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-bold text-[#282C3F]">{app.storeName}</span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-[#535766]">{app.email}</span>
                    <span className="mt-0.5 block text-[11px] text-[#5F636E]">{app.contactName} · {formatDate(app.createdAt)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className={statusClass(app.status)}>{statusLabel(app.status)}</span>
                    <span className="text-[11px] font-bold text-[#C21847]">View details</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <p className="mt-3 flex items-start gap-2 text-[11.5px] text-[#5F636E]">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
        Approval creates a seller account but phone OTP is still required for sign-in. Existing customer/account identity conflicts require manual review.
      </p>

      {menu && menuApp ? (
        <>
          <button type="button" className="fixed inset-0 z-[60] cursor-default" aria-label="Close actions menu" onClick={() => setMenu(null)} tabIndex={-1} />
          <div role="menu" className="fixed z-[61] min-w-[168px] rounded-[4px] border border-[#EAEAEC] bg-white p-1 shadow-[0_8px_24px_rgba(40,44,63,.16)]" style={{ top: menu.top, right: menu.right }}>
            <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] font-semibold text-[#282C3F] hover:bg-[#F5F5F6]" onClick={() => { setMenu(null); setSelectedId(menuApp.id); }}>
              View details
            </button>
            {menuApp.status === "PENDING" && (
              <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] font-semibold text-[#282C3F] hover:bg-[#F5F5F6]" onClick={() => void review(menuApp.id, "UNDER_REVIEW")}>
                <Clock3 size={13} aria-hidden /> Mark reviewing
              </button>
            )}
            {menuApp.status !== "APPROVED" && menuApp.status !== "REJECTED" && (
              <>
                <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] font-semibold text-[#1F7A46] hover:bg-[#F5F5F6]" onClick={() => void review(menuApp.id, "APPROVED")}>
                  <CheckCircle2 size={13} aria-hidden /> Approve
                </button>
                <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-[12px] font-semibold text-[#BE123C] hover:bg-[#F5F5F6]" onClick={() => void review(menuApp.id, "REJECTED")}>
                  <XCircle size={13} aria-hidden /> Reject
                </button>
              </>
            )}
          </div>
        </>
      ) : null}

      <DetailsDrawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title={selected?.storeName ?? "Application details"}
        subtitle={selected ? `${selected.email} · ${selected.businessType}` : undefined}
        badge={selected ? <span className={statusClass(selected.status)}>{statusLabel(selected.status)}</span> : undefined}
        footer={selected ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {actionButtons(selected, true)}
          </div>
        ) : undefined}
      >
        {selected ? (
          <>
            {error ? (
              <p role="alert" className="flex items-center gap-2 rounded-[4px] bg-red-50 px-3 py-2 text-[12px] text-red-700">
                <AlertCircle size={14} aria-hidden /> {error}
              </p>
            ) : null}

            <section>
              <h3 className="compact-section-title">Applicant information</h3>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
                <div className="col-span-2"><dt className="compact-label">Applicant name</dt><dd className="compact-value font-semibold">{selected.contactName}</dd></div>
                <div><dt className="compact-label">Email</dt><dd className="compact-value">{selected.email}</dd></div>
                <div><dt className="compact-label">Phone</dt><dd className="compact-value">{selected.phone}</dd></div>
                <div><dt className="compact-label">Store name</dt><dd className="compact-value">{selected.storeName}</dd></div>
                <div><dt className="compact-label">Store slug</dt><dd className="compact-value">{selected.storeSlug}</dd></div>
              </dl>
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <h3 className="compact-section-title">Application information</h3>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
                <div><dt className="compact-label">Applied</dt><dd className="compact-value">{new Date(selected.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
                <div><dt className="compact-label">Seller type</dt><dd className="compact-value">{selected.businessType}</dd></div>
                <div><dt className="compact-label">Status</dt><dd className="compact-value">{statusLabel(selected.status)}</dd></div>
                <div><dt className="compact-label">Application ID</dt><dd className="compact-value text-[12px] text-[#535766]">{selected.id}</dd></div>
              </dl>
              {selected.message ? (
                <div className="mt-3">
                  <dt className="compact-label">Applicant message</dt>
                  <p className="mt-1 whitespace-pre-wrap rounded-[4px] bg-[#FAFAFB] px-2.5 py-2 text-[12.5px] text-[#535766]">{selected.message}</p>
                </div>
              ) : null}
            </section>

            <section className="border-t border-[#EAEAEC] pt-3">
              <label htmlFor={`review-notes-${selected.id}`} className="compact-section-title">Internal review notes</label>
              <p className="mt-0.5 text-[11.5px] text-[#5F636E]">Only admins can see these notes.</p>
              <textarea
                id={`review-notes-${selected.id}`}
                value={notes[selected.id] ?? selected.reviewNotes ?? ""}
                onChange={(event) => setNote(selected.id, event.target.value)}
                maxLength={2000}
                rows={4}
                placeholder="Add a note about this application…"
                className="compact-input mt-2"
              />
            </section>
          </>
        ) : null}
      </DetailsDrawer>
    </div>
  );
}
