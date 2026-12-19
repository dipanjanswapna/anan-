"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { CmsAnnouncement } from "@/lib/cms";

const storageKey = (id: string) => `anan-cms-announcement-${id}`;

export function CmsAnnouncementBar() {
  const pathname = usePathname();
  const [announcement, setAnnouncement] = useState<CmsAnnouncement | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const hiddenSection = pathname?.startsWith("/admin") || pathname?.startsWith("/seller") || pathname?.startsWith("/login") || pathname?.startsWith("/signup");

  useEffect(() => {
    if (hiddenSection) return;
    let cancelled = false;
    fetch("/api/cms/public/announcement", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: CmsAnnouncement | null) => {
        if (cancelled || !data) return;
        // The API sends no body when nothing is published and the proxy answers
        // with {}. Without this guard the bar paints an empty dark strip.
        const titleText = (data.title ?? "").trim();
        const messageText = (data.message ?? "").trim();
        const ctaText = (data.ctaText ?? "").trim();
        if (!titleText && !messageText && !ctaText) return;
        if (data.frequency === "ONCE" && window.localStorage.getItem(storageKey(data.id))) return;
        if (data.frequency === "SESSION" && window.sessionStorage.getItem(storageKey(data.id))) return;
        setAnnouncement(data);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [hiddenSection, pathname]);

  if (hiddenSection || dismissed || !announcement) return null;

  function dismiss() {
    if (!announcement) return;
    if (announcement.frequency === "ONCE") window.localStorage.setItem(storageKey(announcement.id), "1");
    if (announcement.frequency === "SESSION") window.sessionStorage.setItem(storageKey(announcement.id), "1");
    setDismissed(true);
  }

  const clickHref = announcement?.ctaUrl
    ? `/api/cms/click?type=announcement&id=${encodeURIComponent(announcement.id)}&to=${encodeURIComponent(announcement.ctaUrl)}`
    : null;

  // The bar keeps a fixed minimum height even before the announcement loads,
  // so the page below does not shift when the bar arrives.
  return (
    <div
      role="region"
      aria-label="Site announcement"
      className="relative z-40 min-h-[52px] border-b border-black/5 px-3 py-2 text-center text-[11.5px] font-semibold leading-5 sm:min-h-[36px] sm:text-[12px]"
      style={announcement ? {
        backgroundColor: announcement.backgroundColor || "#282C3F",
        color: announcement.textColor || "#FFFFFF",
      } : undefined}
    >
      {announcement ? (
        <>
          <p className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-center gap-x-2 gap-y-1 pr-6">
            {announcement.title?.trim() ? (
              <span className="font-extrabold uppercase tracking-[.08em]">{announcement.title}</span>
            ) : null}
            {announcement.message?.trim() ? (
              <span className="font-medium opacity-90">{announcement.message}</span>
            ) : null}
            {clickHref && announcement.ctaText?.trim() ? (
              <a href={clickHref} className="underline underline-offset-2 hover:opacity-80">
                {announcement.ctaText}
              </a>
            ) : null}
          </p>
          {announcement.dismissible ? (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss announcement"
              className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full opacity-70 transition hover:bg-black/10 hover:opacity-100"
            >
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
