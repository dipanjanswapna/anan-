"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/**
 * Shared "details on demand" panel.
 * Desktop/tablet: right-side drawer. Phone: full-screen panel.
 * Closes on Escape, backdrop click, and the close button; locks page scroll.
 */
export function DetailsDrawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <button type="button" aria-label="Close details" className="drawer-overlay" onClick={onClose} tabIndex={-1} />
      <aside role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Details"} className="drawer-panel">
        <header className="drawer-header">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[16px] font-extrabold leading-tight tracking-[-.01em] text-[#282C3F]">{title}</h2>
              {badge}
            </div>
            {subtitle ? <p className="mt-1 break-words text-[12px] text-[#535766]">{subtitle}</p> : null}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close details" className="compact-btn compact-btn-ghost h-8 w-8 shrink-0 px-0">
            <X size={15} aria-hidden />
          </button>
        </header>
        <div className="drawer-body compact-page">{children}</div>
        {footer ? <footer className="drawer-footer">{footer}</footer> : null}
      </aside>
    </>
  );
}
