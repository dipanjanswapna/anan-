export type CookieCategory = "necessary" | "analytics" | "marketing" | "functional";

export type CookieConsent = {
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  functional: boolean;
  decidedAt: string;
  version: string;
};

export const COOKIE_CONSENT_VERSION = "1";
export const COOKIE_CONSENT_STORAGE_KEY = "anan_cookie_consent";
export const COOKIE_CONSENT_EVENT = "anan:cookie-consent";

export const COOKIE_CATEGORY_LABELS: Record<CookieCategory, string> = {
  necessary: "Necessary",
  analytics: "Analytics",
  marketing: "Marketing",
  functional: "Functional",
};

export const COOKIE_CATEGORY_DESCRIPTIONS: Record<CookieCategory, string> = {
  necessary:
    "Required for the site to work: sign-in session, cart, checkout and security. These cannot be turned off.",
  analytics:
    "Helps us understand how the site is used so we can improve it. No advertising profile is built.",
  marketing:
    "Used to show relevant offers and measure campaigns. Only set with your permission.",
  functional:
    "Remembers choices such as language and display preferences.",
};

export const DEFAULT_CONSENT: CookieConsent = {
  necessary: true,
  analytics: false,
  marketing: false,
  functional: false,
  decidedAt: "",
  version: COOKIE_CONSENT_VERSION,
};

export function readConsent(): CookieConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookieConsent;
    if (!parsed || parsed.version !== COOKIE_CONSENT_VERSION) return null;
    return {
      necessary: true,
      analytics: Boolean(parsed.analytics),
      marketing: Boolean(parsed.marketing),
      functional: Boolean(parsed.functional),
      decidedAt: parsed.decidedAt || new Date().toISOString(),
      version: parsed.version,
    };
  } catch {
    return null;
  }
}

export function writeConsent(consent: CookieConsent): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(consent));
  } catch {
    // ignore storage errors (private mode, quota)
  }
  try {
    // Mirror to a cookie so server-side code can read the decision.
    const value = encodeURIComponent(JSON.stringify(consent));
    document.cookie = `anan_cookie_consent=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new CustomEvent<CookieConsent>(COOKIE_CONSENT_EVENT, { detail: consent }));
  } catch {
    // ignore
  }
}

export function clearConsent(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(COOKIE_CONSENT_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    document.cookie = "anan_cookie_consent=; Path=/; Max-Age=0; SameSite=Lax";
  } catch {
    // ignore
  }
}

export function acceptAllConsent(): CookieConsent {
  const consent: CookieConsent = {
    necessary: true,
    analytics: true,
    marketing: true,
    functional: true,
    decidedAt: new Date().toISOString(),
    version: COOKIE_CONSENT_VERSION,
  };
  writeConsent(consent);
  return consent;
}

export function rejectNonEssentialConsent(): CookieConsent {
  const consent: CookieConsent = {
    necessary: true,
    analytics: false,
    marketing: false,
    functional: false,
    decidedAt: new Date().toISOString(),
    version: COOKIE_CONSENT_VERSION,
  };
  writeConsent(consent);
  return consent;
}

export function hasConsented(): boolean {
  return readConsent() !== null;
}

export function consentAllows(category: CookieCategory): boolean {
  const consent = readConsent();
  if (!consent) return category === "necessary";
  return consent[category] === true;
}