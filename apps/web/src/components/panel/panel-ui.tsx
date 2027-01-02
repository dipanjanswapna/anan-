"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Printer, X } from "lucide-react";
import { DATE_PRESETS, prettyStatus, trendLabel } from "./panel-lib";

/* Panel design-system primitives. Solid surfaces only — no glass effects.
   Dark mode is scoped: `.panel-dark` on the shell flips these tokens. */

export function PageHeader({ eyebrow, title, sub, actions }: {
  eyebrow: string; title: string; sub?: string; actions?: ReactNode;
}) {
  return (
    <header className="compact-header">
      <div className="min-w-0">
        <span className="compact-eyebrow">{eyebrow}</span>
        <h1 className="compact-title">{title}</h1>
        {sub ? <p className="compact-sub">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}

export function Sparkline({ values, tone = "#D61C4E" }: { values: number[]; tone?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const points = values.map((v, i) =>
    `${(i / (values.length - 1)) * 96},${26 - (v / max) * 22}`).join(" ");
  return (
    <svg viewBox="0 0 96 28" className="hidden h-7 w-24 shrink-0 sm:block" role="img" aria-label="Trend sparkline">
      <polyline points={points} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export function KpiCard({ label, value, trendPct, spark, href, hint }: {
  label: string; value: string; trendPct?: number | null; spark?: number[]; href?: string; hint?: string;
}) {
  const trend = trendLabel(trendPct);
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="compact-label">{label}</p>
        {spark ? <Sparkline values={spark} /> : null}
      </div>
      <p className="mt-1 truncate text-[20px] font-extrabold leading-none tracking-tight text-[#282C3F] panel-ink">{value}</p>
      <p className="mt-1.5 text-[11px] text-[#535766]">
        {trendPct !== undefined ? (
          <span className={trend.tone === "up" ? "font-bold text-[#1F7A46]" : trend.tone === "down" ? "font-bold text-[#BE123C]" : "font-bold"}>
            {trend.text}
          </span>
        ) : null}
        {hint ? <span> {hint}</span> : null}
      </p>
    </>
  );
  const cls = "compact-card block min-w-0 p-3 text-left";
  return href ? <a href={href} className={`${cls} transition hover:border-[#D4D5D9]`}>{body}</a>
    : <div className={cls}>{body}</div>;
}

export function BarChart({ data, format }: {
  data: Array<{ label: string; value: number }>; format?: (v: number) => string;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="flex h-36 items-end gap-1" role="img" aria-label="Bar chart">
      {data.map((d) => (
        <div key={d.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[9px] font-bold text-[#5F636E] opacity-0 transition group-hover:opacity-100">
            {format ? format(d.value) : d.value}
          </span>
          <div className="flex w-full flex-1 items-end">
            <div className="w-full rounded-t-[3px] bg-[#D61C4E] transition-all" style={{ height: `${Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
          <span className="w-full truncate text-center text-[9px] text-[#5F636E]">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

const STATUS_TONES: Record<string, string> = {
  DELIVERED: "is-ok", APPROVED: "is-ok", PAID: "is-ok", PUBLISHED: "is-ok", ACTIVE: "is-ok",
  PENDING_APPROVAL: "is-warn", PENDING_ACCEPTANCE: "is-warn", PENDING_SELLER_ACCEPTANCE: "is-warn",
  PENDING_ADMIN_CONFIRMATION: "is-warn", REQUESTED: "is-warn", UNPAID: "is-warn", CHANGES_REQUESTED: "is-warn",
  CANCELLED: "is-danger", REJECTED: "is-danger", SUSPENDED: "is-danger", HIDDEN: "is-danger", REFUNDED: "is-info",
  PROCESSING: "is-info", SHIPPED: "is-info", ACCEPTED: "is-info", ARCHIVED: "", DRAFT: "",
};

export function StatusPill({ status }: { status: string }) {
  return <span className={`compact-badge ${STATUS_TONES[status] ?? ""}`}>{prettyStatus(status)}</span>;
}

export function DateRangePresets({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return (
    <div className="compact-tabs" role="tablist" aria-label="Date range">
      {DATE_PRESETS.map((preset) => (
        <button key={preset.days} type="button" role="tab" aria-selected={days === preset.days}
          className="compact-tab" onClick={() => onChange(preset.days)}>{preset.label}</button>
      ))}
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="grid gap-2 p-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 animate-pulse rounded-[4px] bg-[#F1F1F3]" />
      ))}
    </div>
  );
}

export function EmptyState({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="compact-empty">
      <p className="font-bold text-[#282C3F]">{title}</p>
      {sub ? <p className="mt-1">{sub}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Inline red-marked field error — the panel rule: no big banners for field problems. */
export function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return <p id={id} role="alert" className="mt-1 text-[11px] font-semibold text-[#BE123C]">{message}</p>;
}

export function fieldClass(error?: string): string {
  return `compact-input ${error ? "border-[#E11D48] focus:border-[#E11D48]" : ""}`;
}

export function ModalForm({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    const prev = document.activeElement as HTMLElement | null;
    node?.querySelector<HTMLElement>("input,textarea,select,button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && node) {
        const focusables = [...node.querySelectorAll<HTMLElement>("button,input,textarea,select,a[href]")]
          .filter((el) => !el.hasAttribute("disabled"));
        if (!focusables.length) return;
        const first = focusables[0]; const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-[#282C3F]/55 p-3 sm:items-center" role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title}
        className="max-h-[92vh] w-full max-w-[520px] overflow-y-auto rounded-[6px] bg-white shadow-2xl panel-surface">
        <div className="flex items-center justify-between border-b border-[#EAEAEC] px-4 py-3">
          <h2 className="text-[14px] font-extrabold text-[#282C3F] panel-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-[4px] text-[#535766] hover:bg-[#F5F5F6]">
            <X size={15} aria-hidden />
          </button>
        </div>
        <div className="grid gap-3 px-4 py-3">{children}</div>
        {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-[#EAEAEC] px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" className="compact-btn panel-no-print" onClick={() => window.print()}>
      <Printer size={13} aria-hidden /> {label}
    </button>
  );
}

/** Warn before leaving a form with unsaved changes (browser-level guard). */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
}
