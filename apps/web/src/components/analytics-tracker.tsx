"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { canTrackAnalytics, analyticsPagePath, referrerHostFor } from "@/lib/analytics-client";
import { COOKIE_CONSENT_EVENT, consentAllows } from "@/lib/cookie-consent";

const VITALS_PATH = "/api/analytics/vitals";
const PAGEVIEW_PATH = "/api/analytics/pageview";

type BrowserVitalMetric = "LCP" | "INP" | "CLS" | "TTFB" | "FCP";

function doNotTrackEnabled(): boolean {
  if (typeof navigator === "undefined") return true;
  const dnt = navigator.doNotTrack ?? (window as unknown as { doNotTrack?: string }).doNotTrack;
  return dnt === "1" || dnt === "yes";
}

function enabledFor(pathname: string | null): boolean {
  return canTrackAnalytics({
    analyticsConsent: consentAllows("analytics"),
    doNotTrack: doNotTrackEnabled(),
    pathname,
  });
}

function postJson(url: string, body: Record<string, unknown>): void {
  try {
    void fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
      cache: "no-store",
    }).catch(() => undefined);
  } catch {
    // Never let analytics break the page.
  }
}

/**
 * Anonymous storefront performance and traffic collector, mounted once in the
 * root layout. It sends nothing until the visitor has accepted the Analytics
 * cookie category, and nothing at all when Do Not Track is on or on private
 * paths (`/admin`, `/seller`, `/api`).
 *
 * Page views fire on route changes. Core Web Vitals (LCP, INP, CLS, TTFB, FCP)
 * are observed with the browser's PerformanceObserver API and sent once per
 * page when the visitor leaves or hides the tab. The server rates every value;
 * the browser only reports the number.
 */
export function AnalyticsTracker() {
  const pathname = usePathname();
  const [allowed, setAllowed] = useState(false);
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    const refresh = () => setAllowed(enabledFor(pathname));
    refresh();
    const onConsent = () => refresh();
    window.addEventListener(COOKIE_CONSENT_EVENT, onConsent);
    window.addEventListener("storage", onConsent);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, onConsent);
      window.removeEventListener("storage", onConsent);
    };
  }, [pathname]);

  // Page views: one per route change while tracking is allowed.
  useEffect(() => {
    if (!allowed || !pathname) return;
    const path = analyticsPagePath(pathname);
    if (!path || lastPath.current === path) return;
    lastPath.current = path;
    const host = typeof window !== "undefined" ? window.location.host : "";
    const referrer = typeof document !== "undefined" ? document.referrer : "";
    const referrerHost = referrerHostFor(referrer, host);
    postJson(PAGEVIEW_PATH, referrerHost ? { path, referrerHost } : { path });
  }, [allowed, pathname]);

  // Web Vitals: observe one page view, report once on leave/hide.
  useEffect(() => {
    if (!allowed || !pathname || typeof window === "undefined" || typeof PerformanceObserver === "undefined") return;
    const path = analyticsPagePath(pathname);
    if (!path) return;

    const values: Partial<Record<BrowserVitalMetric, number>> = {};
    const observers: PerformanceObserver[] = [];
    const sent = new Set<BrowserVitalMetric>();

    const observe = (type: string, callback: (entries: PerformanceEntryList) => void) => {
      try {
        const observer = new PerformanceObserver((list) => callback(list.getEntries()));
        observer.observe({ type, buffered: true } as PerformanceObserverInit);
        observers.push(observer);
      } catch {
        // This browser does not support the entry type.
      }
    };

    observe("largest-contentful-paint", (entries) => {
      const last = entries[entries.length - 1] as (PerformanceEntry & { startTime: number }) | undefined;
      if (last) values.LCP = last.startTime;
    });
    observe("layout-shift", (entries) => {
      let total = values.CLS ?? 0;
      for (const entry of entries) {
        const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
        if (!shift.hadRecentInput && typeof shift.value === "number") total += shift.value;
      }
      values.CLS = Math.max(0, total);
    });
    observe("paint", (entries) => {
      const fcp = entries.find((entry) => entry.name === "first-contentful-paint");
      if (fcp) values.FCP = fcp.startTime;
    });
    observe("event", (entries) => {
      for (const entry of entries) {
        const timing = entry as PerformanceEntry & { interactionId?: number; duration: number };
        if (timing.interactionId && timing.duration > 0) {
          values.INP = Math.max(values.INP ?? 0, timing.duration);
        }
      }
    });
    observe("first-input", (entries) => {
      const first = entries[0] as (PerformanceEntry & { processingStart?: number }) | undefined;
      if (first && values.INP === undefined) values.INP = first.duration;
    });

    try {
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (navigation && Number.isFinite(navigation.responseStart)) values.TTFB = Math.max(0, navigation.responseStart);
    } catch {
      // Navigation timing unavailable.
    }

    const flush = () => {
      for (const metric of Object.keys(values) as BrowserVitalMetric[]) {
        if (sent.has(metric)) continue;
        const value = values[metric];
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
        // CLS is a unitless score; the server caps all values at 600000.
        if (value > 600000) continue;
        sent.add(metric);
        postJson(VITALS_PATH, { path, metric, value: Math.round(value * 1000) / 1000 });
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const observer of observers) observer.disconnect();
    };
  }, [allowed, pathname]);

  return null;
}

