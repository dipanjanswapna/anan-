"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";

type GoogleIdentity = {
  accounts?: {
    id?: {
      initialize: (options: {
        client_id: string;
        callback: (response: { credential?: string }) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        nonce?: string;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: { theme?: string; size?: string; shape?: string; text?: string; width?: number },
      ) => void;
      prompt: () => void;
    };
  };
};


const homeFor = (role: string, nextPath: string) => {
  if (nextPath && nextPath !== "/account") return nextPath;
  if (role === "SELLER") return "/seller/dashboard";
  if (role === "ADMIN" || role === "STAFF") return "/admin";
  return "/account";
};

/**
 * Google One Tap sign-in.
 *
 * Loads Google Identity Services only when a client id is configured. Google
 * shows its One Tap prompt and button; the returned ID token is posted to the
 * same-origin bridge, which sets the httpOnly ANAN session cookie. Nothing
 * loads when NEXT_PUBLIC_GOOGLE_CLIENT_ID is empty.
 */
export function GoogleOneTap({ clientId, nextPath = "/account" }: { clientId: string; nextPath?: string }) {
  const router = useRouter();
  const buttonRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mfaToken, setMfaToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaMessage, setMfaMessage] = useState("");
  const [linkingCredential, setLinkingCredential] = useState("");
  const [linkingPassword, setLinkingPassword] = useState("");
  const nonceRef = useRef("");

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;

    async function handleCredential(response: { credential?: string }) {
      if (!response.credential) return;
      setBusy(true);
      setError("");
      try {
        const result = await fetch("/api/auth/google/one-tap", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ credential: response.credential, nonce: nonceRef.current || undefined }),
        });
        const data = (await result.json().catch(() => ({}))) as { message?: string; user?: { role?: string }; mfaRequired?: boolean; mfaChallengeToken?: string; linkingRequired?: boolean };
        if (!result.ok) throw new Error(data.message ?? "Google sign-in failed. Try again.");
        if (data.linkingRequired === true) {
          setLinkingCredential(response.credential ?? "");
          setError("");
          return;
        }
        if (data.mfaRequired === true && typeof data.mfaChallengeToken === "string") {
          setMfaToken(data.mfaChallengeToken);
          setMfaMessage(data.message ?? "Enter your authenticator code to finish signing in.");
          setMfaCode("");
          return;
        }
        window.dispatchEvent(new Event("anan:auth-changed"));
        router.push(homeFor(data.user?.role ?? "", nextPath));
        router.refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Google sign-in failed. Try again.");
      } finally {
        setBusy(false);
      }
    }

    function init() {
      if (cancelled) return;
      const api = (window as unknown as { google?: GoogleIdentity }).google?.accounts?.id;
      if (!api) return;
      const nonce = crypto.randomUUID().replace(/-/g, "");
      nonceRef.current = nonce;
      api.initialize({
        client_id: clientId,
        callback: (response) => void handleCredential(response),
        auto_select: false,
        cancel_on_tap_outside: true,
        nonce,
      });
      if (buttonRef.current) {
        api.renderButton(buttonRef.current, {
          theme: "outline",
          size: "large",
          shape: "rectangular",
          text: "continue_with",
          width: 320,
        });
      }
      api.prompt();
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-google-gsi="1"]');
    if (existing) {
      if ((window as unknown as { google?: GoogleIdentity }).google?.accounts?.id) init();
      else existing.addEventListener("load", init, { once: true });
    } else {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.dataset.googleGsi = "1";
      script.addEventListener("load", init, { once: true });
      script.addEventListener("error", () => setError("Google sign-in could not be loaded."));
      document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
    };
  }, [clientId, nextPath, router]);

  async function submitMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await fetch("/api/auth/password/login/mfa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challengeToken: mfaToken, code: mfaCode.trim().toUpperCase() }),
      });
      const data = (await result.json().catch(() => ({}))) as { message?: string; user?: { role?: string } };
      if (!result.ok) throw new Error(data.message ?? "That code could not be verified.");
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.push(homeFor(data.user?.role ?? "", nextPath));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  async function submitLinking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await fetch("/api/auth/google/one-tap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: linkingCredential, password: linkingPassword, nonce: nonceRef.current || undefined }),
      });
      const data = (await result.json().catch(() => ({}))) as { message?: string; user?: { role?: string }; mfaRequired?: boolean; mfaChallengeToken?: string };
      if (!result.ok) throw new Error(data.message ?? "Could not link Google. Try again.");
      if (data.mfaRequired === true && typeof data.mfaChallengeToken === "string") {
        setLinkingCredential("");
        setLinkingPassword("");
        setMfaToken(data.mfaChallengeToken);
        setMfaMessage(data.message ?? "Enter your authenticator code to finish signing in.");
        setMfaCode("");
        return;
      }
      setLinkingCredential("");
      setLinkingPassword("");
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.push(homeFor(data.user?.role ?? "", nextPath));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not link Google. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (linkingCredential) {
    return (
      <form onSubmit={(event) => void submitLinking(event)} className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#C21847]">Link Google to your account</p>
        <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766]">Enter your ANAN password to confirm linking this Google account.</p>
        <input
          type="password"
          autoComplete="current-password"
          value={linkingPassword}
          onChange={(event) => setLinkingPassword(event.target.value)}
          placeholder="Account password"
          className="mt-3 h-11 w-full rounded-[4px] border border-[#D4D5D9] px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-[#FF3F6C]"
        />
        {error ? <p role="alert" className="mt-2 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
        <button type="submit" disabled={busy || !linkingPassword} className="cta-primary mt-3 h-11 w-full">
          {busy ? "Linking…" : "Link Google"}
        </button>
      </form>
    );
  }

  if (!clientId) return null;

  if (mfaToken) {
    return (
      <form onSubmit={(event) => void submitMfa(event)} className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-white p-4">
        <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#C21847]">Two-factor verification</p>
        <p className="mt-1.5 text-[11.5px] leading-5 text-[#535766]">{mfaMessage}</p>
        <input
          inputMode="text"
          autoComplete="one-time-code"
          maxLength={9}
          value={mfaCode}
          onChange={(event) => setMfaCode(event.target.value)}
          placeholder="000000 or XXXX-XXXX"
          className="mt-3 h-11 w-full rounded-[4px] border border-[#D4D5D9] px-3 text-center text-[16px] font-bold tracking-[.2em] text-[#282C3F] outline-none focus:border-[#FF3F6C]"
        />
        {error ? <p role="alert" className="mt-2 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
        <button type="submit" disabled={busy} className="cta-primary mt-3 h-11 w-full">
          {busy ? "Verifying…" : "Verify and sign in"}
        </button>
      </form>
    );
  }

  return (
    <div className="mt-4">
      <div className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[.12em] text-[#5F636E]">
        <span className="h-px flex-1 bg-[#EAEAEC]" />
        or
        <span className="h-px flex-1 bg-[#EAEAEC]" />
      </div>
      <div ref={buttonRef} className="mt-3 flex min-h-[40px] justify-center" />
      {busy ? (
        <p role="status" className="mt-2 flex items-center justify-center gap-1.5 text-[11.5px] text-[#535766]">
          <LoaderCircle size={13} className="animate-spin" aria-hidden /> Signing in with Google…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
