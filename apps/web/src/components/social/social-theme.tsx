"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type SocialTheme = "light" | "dark" | "system";
export type SocialResolvedTheme = "light" | "dark";

type SocialThemeContextValue = {
  theme: SocialTheme;
  resolvedTheme: SocialResolvedTheme;
  setTheme: (theme: SocialTheme) => void;
  /** Light → Dark → System → Light. Used by the compact header switch. */
  cycleTheme: () => void;
};

const SocialThemeContext = createContext<SocialThemeContextValue | null>(null);

const STORAGE_KEY = "anan-social-theme";
const DARK_BODY_CLASS = "social-dark-body";

function isTheme(value: unknown): value is SocialTheme {
  return value === "light" || value === "dark" || value === "system";
}

function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolve(theme: SocialTheme): SocialResolvedTheme {
  if (theme === "system") return systemPrefersDark() ? "dark" : "light";
  return theme;
}

/**
 * Keeps the document in sync with the resolved Social theme. The Social scope
 * owns its own tokens (`.social-scope.dark`); the document-level hints only
 * make native scrollbars, form controls and the overscroll area match, and are
 * removed again when the visitor leaves Social so the storefront stays light.
 */
function applyToDocument(resolved: SocialResolvedTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.socialTheme = resolved;
  root.style.colorScheme = resolved;
  document.body?.classList.toggle(DARK_BODY_CLASS, resolved === "dark");
}

function clearDocumentHints() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  delete root.dataset.socialTheme;
  root.style.removeProperty("color-scheme");
  document.body?.classList.remove(DARK_BODY_CLASS);
}

export function SocialThemeProvider({
  children,
  initialTheme = "system",
  userId,
}: {
  children: React.ReactNode;
  initialTheme?: SocialTheme;
  userId?: string | null;
}) {
  const [theme, setThemeState] = useState<SocialTheme>(isTheme(initialTheme) ? initialTheme : "system");
  // Always start from the server-rendered light value so hydration matches;
  // the pre-hydration script in the Social layout has already painted the real
  // theme, and the effect below reconciles React state on the client.
  const [resolved, setResolved] = useState<SocialResolvedTheme>("light");

  // Read the stored guest preference, then (for a signed-in creator) the server
  // preference. The pre-hydration script in the Social layout already painted
  // the right attribute, so this only reconciles React state.
  useEffect(() => {
    let stored: SocialTheme | null = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      stored = isTheme(raw) ? raw : null;
    } catch {
      stored = null;
    }
    const next = stored ?? "system";
    setThemeState(next);
    setResolved(resolve(next));

    if (!userId) return;
    let cancelled = false;
    fetch("/api/social/preferences", { credentials: "include", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { theme?: string } | null) => {
        if (cancelled || !isTheme(data?.theme)) return;
        setThemeState(data.theme);
        setResolved(resolve(data.theme));
        try {
          localStorage.setItem(STORAGE_KEY, data.theme);
        } catch {
          /* storage blocked: keep the in-memory theme */
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Follow the operating-system theme while "system" is selected.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => {
      setResolved((current) => {
        const next = resolve(theme);
        return current === next ? current : next;
      });
    };
    media.addEventListener("change", handler);
    return () => media.removeEventListener("change", handler);
  }, [theme]);

  // Keep other tabs of the same browser in sync.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next = isTheme(event.newValue) ? event.newValue : "system";
      setThemeState(next);
      setResolved(resolve(next));
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, []);

  useEffect(() => {
    applyToDocument(resolved);
  }, [resolved]);

  // Leaving /social restores the storefront's light document defaults.
  useEffect(() => {
    if (typeof window === "undefined") return;
    return () => clearDocumentHints();
  }, []);

  const setTheme = useCallback(
    (next: SocialTheme) => {
      setThemeState(next);
      setResolved(resolve(next));
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* storage blocked: the choice still applies for this page view */
      }
      if (userId) {
        fetch("/api/social/preferences", {
          method: "PATCH",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ theme: next }),
        }).catch(() => {
          /* best effort: the local preference already applied */
        });
      }
    },
    [userId],
  );

  const cycleTheme = useCallback(() => {
    setTheme(theme === "light" ? "dark" : theme === "dark" ? "system" : "light");
  }, [setTheme, theme]);

  const value = useMemo(
    () => ({ theme, resolvedTheme: resolved, setTheme, cycleTheme }),
    [theme, resolved, setTheme, cycleTheme],
  );

  return (
    <SocialThemeContext.Provider value={value}>
      <div
        className={`social-scope ${resolved === "dark" ? "dark" : ""}`}
        data-social-theme={resolved}
      >
        {children}
      </div>
    </SocialThemeContext.Provider>
  );
}

export function useSocialTheme(): SocialThemeContextValue {
  const value = useContext(SocialThemeContext);
  if (!value) {
    // Safe fallback for a component rendered outside the provider.
    return {
      theme: "system",
      resolvedTheme: "light",
      setTheme: () => {},
      cycleTheme: () => {},
    };
  }
  return value;
}
