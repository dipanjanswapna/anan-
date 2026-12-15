"use client";

import { useEffect, useState } from "react";
import { Cookie, Settings2, X } from "lucide-react";
import {
  COOKIE_CATEGORY_DESCRIPTIONS,
  COOKIE_CATEGORY_LABELS,
  type CookieCategory,
  type CookieConsent,
  acceptAllConsent,
  readConsent,
  rejectNonEssentialConsent,
  writeConsent,
} from "@/lib/cookie-consent";

const CATEGORIES: CookieCategory[] = ["necessary", "analytics", "marketing", "functional"];

export function CookieConsentBanner() {
  const [consent, setConsent] = useState<CookieConsent | null>(null);
  const [mounted, setMounted] = useState(false);
  const [showBanner, setShowBanner] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [draft, setDraft] = useState({
    analytics: false,
    marketing: false,
    functional: false,
  });

  useEffect(() => {
    setMounted(true);
    const existing = readConsent();
    setConsent(existing);
    setShowBanner(existing === null);
    if (existing) {
      setDraft({
        analytics: existing.analytics,
        marketing: existing.marketing,
        functional: existing.functional,
      });
    }
  }, []);

  if (!mounted) return null;

  function handleAcceptAll() {
    const next = acceptAllConsent();
    setConsent(next);
    setShowBanner(false);
    setShowPrefs(false);
  }

  function handleRejectAll() {
    const next = rejectNonEssentialConsent();
    setConsent(next);
    setShowBanner(false);
    setShowPrefs(false);
  }

  function handleSavePrefs() {
    const next: CookieConsent = {
      necessary: true,
      analytics: draft.analytics,
      marketing: draft.marketing,
      functional: draft.functional,
      decidedAt: new Date().toISOString(),
      version: "1",
    };
    writeConsent(next);
    setConsent(next);
    setShowBanner(false);
    setShowPrefs(false);
  }

  function openPrefs() {
    if (consent) {
      setDraft({
        analytics: consent.analytics,
        marketing: consent.marketing,
        functional: consent.functional,
      });
    }
    setShowPrefs(true);
  }

  return (
    <>
      {/* Banner */}
      {showBanner && !showPrefs && (
        <div
          role="dialog"
          aria-live="polite"
          aria-label="Cookie consent"
          className="fixed inset-x-0 bottom-0 z-[150] border-t border-[#EAEAEC] bg-white shadow-[0_-8px_30px_rgba(34,48,63,.12)]"
        >
          <div className="container-shell flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-[6px] bg-[#FFF0F4] text-[#D61C4E]" aria-hidden>
                <Cookie size={16} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-extrabold text-[#282C3F]">We use cookies on ANAN</p>
                <p className="mt-1 text-[12px] leading-5 text-[#535766]">
                  ANAN uses cookies to keep you signed in, remember your cart and improve the site. You can accept all, reject non-essential cookies, or choose which to allow. See our{" "}
                  <a href="/privacy" className="font-bold text-[#D61C4E] underline">
                    Privacy Policy
                  </a>{" "}
                  page for details.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <button
                type="button"
                onClick={handleRejectAll}
                className="h-10 rounded-[4px] border border-[#E4E5E9] px-4 text-[12px] font-bold text-[#535766] transition hover:border-[#D61C4E] hover:text-[#D61C4E]"
              >
                Reject all
              </button>
              <button
                type="button"
                onClick={openPrefs}
                className="h-10 rounded-[4px] border border-[#E4E5E9] px-4 text-[12px] font-bold text-[#535766] transition hover:border-[#D61C4E] hover:text-[#D61C4E]"
              >
                Customize
              </button>
              <button
                type="button"
                onClick={handleAcceptAll}
                className="h-10 rounded-[4px] bg-[#D61C4E] px-5 text-[12px] font-extrabold text-white transition hover:bg-[#C21847]"
              >
                Accept all
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preferences modal */}
      {showPrefs && (
        <div
          className="fixed inset-0 z-[160] flex items-end justify-center bg-black/50 p-3 sm:items-center"
          role="presentation"
          onClick={() => setShowPrefs(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Cookie preferences"
            className="w-full max-w-[520px] rounded-[8px] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[14px] font-extrabold text-[#282C3F]">Cookie preferences</p>
                <p className="mt-1 text-[12px] leading-5 text-[#535766]">
                  Choose which cookies you allow. Necessary cookies are always on.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowPrefs(false)}
                className="grid h-8 w-8 place-items-center rounded-[4px] text-[#5F636E] transition hover:bg-[#F4F4F6]"
              >
                <X size={16} />
              </button>
            </div>

            <ul className="mt-4 space-y-3">
              {CATEGORIES.map((cat) => {
                const isNecessary = cat === "necessary";
                const checked = isNecessary ? true : draft[cat as "analytics" | "marketing" | "functional"];
                return (
                  <li key={cat} className="rounded-[6px] border border-[#EAEAEC] p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-[#282C3F]">
                          {COOKIE_CATEGORY_LABELS[cat]}
                        </p>
                        <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">
                          {COOKIE_CATEGORY_DESCRIPTIONS[cat]}
                        </p>
                      </div>
                      <label className="relative inline-flex shrink-0 cursor-pointer items-center">
                        <input
                          type="checkbox"
                          className="peer sr-only"
                          checked={checked}
                          disabled={isNecessary}
                          onChange={(e) => {
                            if (isNecessary) return;
                            setDraft((prev) => ({ ...prev, [cat]: e.target.checked }));
                          }}
                        />
                        <span
                          className={`block h-6 w-11 rounded-full transition ${checked ? "bg-[#D61C4E]" : "bg-[#D4D5D9]"} ${isNecessary ? "opacity-60" : ""}`}
                        />
                        <span
                          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? "translate-x-5" : ""}`}
                        />
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={handleRejectAll}
                className="h-10 flex-1 rounded-[4px] border border-[#E4E5E9] text-[12px] font-bold text-[#535766]"
              >
                Reject all
              </button>
              <button
                type="button"
                onClick={handleSavePrefs}
                className="h-10 flex-1 rounded-[4px] bg-[#D61C4E] text-[12px] font-extrabold text-white transition hover:bg-[#C21847]"
              >
                Save choices
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reopen settings button (after consent) */}
      {consent && !showBanner && !showPrefs && (
        <button
          type="button"
          onClick={openPrefs}
          aria-label="Cookie settings"
          className="fixed bottom-4 left-4 z-[140] grid h-10 w-10 place-items-center rounded-full border border-[#E4E5E9] bg-white text-[#535766] shadow-lg transition hover:border-[#D61C4E] hover:text-[#D61C4E]"
        >
          <Settings2 size={16} />
        </button>
      )}
    </>
  );
}