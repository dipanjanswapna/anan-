"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type SocialTheme = "light" | "dark" | "system";
export type SocialResolvedTheme = "light" | "dark";

type SocialThemeContextValue = {
  theme: SocialTheme;
  resolvedTheme: SocialResolvedTheme;
  setTheme: (theme: SocialTheme) => void;
};

const SocialThemeContext = createContext<SocialThemeContextValue | null>(null);

const STORAGE_KEY = "anan-social-theme";

function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolve(theme: SocialTheme): SocialResolvedTheme {
  if (theme === "system") return systemPrefersDark() ? "dark" : "light";
  return theme;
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
  const [theme, setThemeState] = useState<SocialTheme>(initialTheme);
  const [resolved, setResolved] = useState<SocialResolvedTheme>(resolve(initialTheme));

  // Load guest preference first, then server preference if logged in.
  useEffect(() => {
    let stored: SocialTheme | null = null;
    try {
      stored = (localStorage.getItem(STORAGE_KEY) as SocialTheme | null) ?? null;
    } catch {
      stored = null;
    }
    if (stored === "light" || stored === "dark" || stored === "system") {
      setThemeState(stored);
      setResolved(resolve(stored));
    }
    if (userId) {
      fetch("/api/social/preferences", { credentials: "include" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          const serverTheme = data?.theme as SocialTheme | undefined;
          if (serverTheme === "light" || serverTheme === "dark" || serverTheme === "system") {
            setThemeState(serverTheme);
            setResolved(resolve(serverTheme));
            try {
              localStorage.setItem(STORAGE_KEY, serverTheme);
            } catch {
              /* ignore */
            }
          }
        })
        .catch(() => {
          /* offline: keep local preference */
        });
    }
  }, [userId]);

  // React to system changes when in system mode.
  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => {
      if (theme === "system") setResolved(systemPrefersDark() ? "dark" : "light");
    };
    media.addEventListener("change", handler);
    return () => media.removeEventListener("change", handler);
  }, [theme]);

  useEffect(() => {
    setResolved(resolve(theme));
  }, [theme]);

  const setTheme = useCallback(
    (next: SocialTheme) => {
      setThemeState(next);
      setResolved(resolve(next));
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* ignore */
      }
      if (userId) {
        fetch("/api/social/preferences", {
          method: "PATCH",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ theme: next }),
        }).catch(() => {
          /* best effort */
        });
      }
    },
    [userId],
  );

  const value = useMemo(
    () => ({ theme, resolvedTheme: resolved, setTheme }),
    [theme, resolved, setTheme],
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

export function useSocialTheme() {
  const value = useContext(SocialThemeContext);
  if (!value) {
    // Safe fallback for components rendered outside the provider.
    return { theme: "system" as SocialTheme, resolvedTheme: "light" as SocialResolvedTheme, setTheme: () => {} };
  }
  return value;
}
