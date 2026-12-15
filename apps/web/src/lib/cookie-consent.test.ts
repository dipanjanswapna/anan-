import { describe, it, expect, beforeEach } from "vitest";
import {
  acceptAllConsent,
  clearConsent,
  hasConsented,
  readConsent,
  rejectNonEssentialConsent,
  writeConsent,
  type CookieConsent,
} from "./cookie-consent";

type Listener = (event: Event) => void;

function installWindow() {
  const store = new Map<string, string>();
  const listeners: Listener[] = [];
  const fakeWindow = {
    localStorage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    dispatchEvent: (event: Event) => {
      for (const listener of listeners) listener(event);
      return true;
    },
    addEventListener: (type: string, listener: Listener) => {
      if (type === "anan:cookie-consent") listeners.push(listener);
    },
  };
  (globalThis as any).window = fakeWindow;
  (globalThis as any).document = { cookie: "" };
  return { store };
}

describe("cookie consent storage", () => {
  beforeEach(() => {
    installWindow();
  });

  it("starts with no consent", () => {
    expect(hasConsented()).toBe(false);
    expect(readConsent()).toBeNull();
  });

  it("stores an accept-all consent and reads it back", () => {
    const consent = acceptAllConsent();
    expect(consent.necessary).toBe(true);
    expect(consent.analytics).toBe(true);
    expect(consent.marketing).toBe(true);
    expect(consent.functional).toBe(true);
    expect(hasConsented()).toBe(true);
    const read = readConsent();
    expect(read).not.toBeNull();
    expect(read!.analytics).toBe(true);
  });

  it("stores a reject-all consent with only necessary cookies", () => {
    const consent = rejectNonEssentialConsent();
    expect(consent.analytics).toBe(false);
    expect(consent.marketing).toBe(false);
    expect(consent.functional).toBe(false);
    expect(readConsent()!.analytics).toBe(false);
  });

  it("writes a custom consent", () => {
    const custom: CookieConsent = {
      necessary: true,
      analytics: true,
      marketing: false,
      functional: false,
      decidedAt: new Date().toISOString(),
      version: "1",
    };
    writeConsent(custom);
    expect(readConsent()!.analytics).toBe(true);
    expect(readConsent()!.marketing).toBe(false);
  });

  it("clears stored consent", () => {
    acceptAllConsent();
    expect(hasConsented()).toBe(true);
    clearConsent();
    expect(hasConsented()).toBe(false);
  });

  it("keeps consent after a version bump it does not match", () => {
    const stale = {
      necessary: true,
      analytics: true,
      marketing: false,
      functional: false,
      decidedAt: new Date().toISOString(),
      version: "0",
    };
    (globalThis as any).window.localStorage.setItem(
      "anan_cookie_consent",
      JSON.stringify(stale),
    );
    expect(hasConsented()).toBe(false);
  });
});
