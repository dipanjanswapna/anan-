"use client";

import { useRouter } from "next/navigation";
import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { TotpSetupDetails } from "@/components/totp-setup-details";

const fieldClass =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const labelClass = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";

/**
 * Owner and staff sign-in with a password.
 *
 * The same account works with an email address or a mobile number. Phone OTP
 * stays available below for staff who prefer it. A CUSTOMER or SELLER session
 * is refused here even when the password is correct; the API checks the role.
 *
 * After the password, the API may ask for a second factor: a TOTP code from
 * an authenticator app for enrolled accounts (`mfaMethod: "TOTP"`), a phone
 * code otherwise, or a recovery code (XXXX-XXXX) for either. The form shows
 * the hint the API sent and lets the user type either kind of code.
 *
 * A privileged account with no second factor yet gets a short-lived setup
 * token instead of a session. The form then shows the authenticator secret;
 * the session is created only after the first 6-digit code is confirmed. This
 * keeps the rule that a password alone never opens the admin console.
 */
type GoogleIdentity = {
  accounts?: {
    id?: {
      initialize: (options: {
        client_id: string;
        callback: (response: { credential?: string }) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: { theme?: string; size?: string; shape?: string; text?: string; width?: number },
      ) => void;
      prompt?: () => void;
    };
  };
};

export function AdminPasswordForm({ nextPath = "/admin" }: { nextPath?: string }) {
  const router = useRouter();
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const googleClientId = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Set when the password was accepted and a phone/TOTP code is required. The
  // challenge token is kept only in memory for this sign-in attempt; it is
  // spent by the first correct code and expires in five minutes.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaMethod, setMfaMethod] = useState<string | null>(null);
  const [mfaHint, setMfaHint] = useState("");
  // First-time authenticator setup (no second factor yet).
  const [setupToken, setSetupToken] = useState<string | null>(null);
  const [setupSecret, setSetupSecret] = useState("");
  const [setupUri, setSetupUri] = useState("");
  const [setupHint, setSetupHint] = useState("");
  const [setupAuthPassword, setSetupAuthPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  async function postJson(path: string, body: unknown) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "Sign-in failed. Check your details and password.");
    return data as Record<string, unknown>;
  }

  async function applyLoginData(data: Record<string, unknown>, usedPassword: string) {
    // Two-step accounts: identity was accepted but no session exists yet.
    if (typeof data?.mfaChallengeToken === "string") {
      setMfaToken(data.mfaChallengeToken);
      setMfaMethod(typeof data.mfaMethod === "string" ? data.mfaMethod : null);
      setMfaHint(typeof data.message === "string" ? data.message : "Sign-in accepted. Enter your code to finish signing in.");
      setPassword("");
      setBusy(false);
      return;
    }
    // First sign-in for a mandatory account with no second factor yet: no
    // session exists until the first authenticator code is confirmed.
    if (data?.mfaSetupRequired === true && typeof data?.mfaSetupToken === "string") {
      const begin = await postJson("/api/auth/password/admin/totp/setup/begin", {
        setupToken: data.mfaSetupToken,
        password: usedPassword,
      });
      setSetupToken(data.mfaSetupToken);
      setSetupAuthPassword(usedPassword);
      setSetupSecret(typeof begin.secret === "string" ? begin.secret : "");
      setSetupUri(typeof begin.otpauthUri === "string" ? begin.otpauthUri : "");
      setSetupHint(
        typeof begin.message === "string"
          ? begin.message
          : "Add this secret to your authenticator app, then enter the 6-digit code it shows.",
      );
      setCode("");
      setBusy(false);
      return;
    }
    window.dispatchEvent(new Event("anan:auth-changed"));
    router.replace(nextPath);
    router.refresh();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await postJson("/api/auth/password/login", {
        identifier: identifier.trim(),
        password,
        workspace: "ADMIN",
      });
      await applyLoginData(data, password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed. Check your details and password.");
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!googleClientId) return;
    let cancelled = false;

    async function handleCredential(response: { credential?: string }) {
      if (!response.credential) return;
      setBusy(true);
      setError("");
      try {
        const data = await postJson("/api/auth/admin/google", { credential: response.credential });
        await applyLoginData(data, "");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Google sign-in failed. Try again.");
        setBusy(false);
      }
    }

    function init() {
      if (cancelled) return;
      const api = (window as unknown as { google?: GoogleIdentity }).google?.accounts?.id;
      if (!api) return;
      api.initialize({
        client_id: googleClientId,
        callback: (response) => void handleCredential(response),
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      if (googleButtonRef.current) {
        api.renderButton(googleButtonRef.current, {
          theme: "outline",
          size: "large",
          shape: "rectangular",
          text: "continue_with",
          width: 320,
        });
      }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleClientId]);

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mfaToken) return;
    setBusy(true);
    setError("");
    try {
      await postJson("/api/auth/password/admin/login/mfa", { challengeToken: mfaToken, code: code.trim() });
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.replace(nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code is wrong. Check the number again.");
      setBusy(false);
    }
  }

  async function submitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setupToken) return;
    setBusy(true);
    setError("");
    try {
      const result = await postJson("/api/auth/password/admin/totp/setup/confirm", {
        setupToken,
        password: setupAuthPassword,
        code: code.trim(),
      });
      const codes = Array.isArray(result.recoveryCodes) ? result.recoveryCodes.map(String) : [];
      setSetupToken(null);
      setSetupSecret("");
      setSetupUri("");
      setPassword("");
      setSetupAuthPassword("");
      window.dispatchEvent(new Event("anan:auth-changed"));
      if (codes.length) {
        setRecoveryCodes(codes);
        setBusy(false);
        return;
      }
      router.replace(nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code is wrong. Check your phone and try again.");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]">
        <ShieldCheck size={12} aria-hidden /> Owner and staff sign-in
      </p>
      <h2 className="mt-1.5 text-[15px] font-extrabold text-[#282C3F]">Email &amp; password or Google</h2>
      <p className="mt-1 text-[11px] leading-4 text-[#5F636E]">
        Sign in with your approved ANAN admin email and password, or continue with Google. The backend checks role, permissions, account status and 2FA policy for both methods.
      </p>

      {recoveryCodes.length ? (
        <div className="mt-4 space-y-3.5">
          <p className="rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#535766]">
            Two-step sign-in is on. Save these recovery codes somewhere safe. Each code works once if you lose your
            authenticator app.
          </p>
          <ul className="grid grid-cols-2 gap-1.5 rounded-[4px] border border-[#EAEAEC] p-3 font-mono text-[12px] text-[#282C3F]">
            {recoveryCodes.map((recovery) => (
              <li key={recovery}>{recovery}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              router.replace(nextPath);
              router.refresh();
            }}
            className="cta-primary h-12 w-full"
          >
            Continue to admin console
          </button>
        </div>
      ) : null}

      {setupToken ? (
        <form onSubmit={submitSetup} className="mt-4 space-y-3.5" noValidate>
          <p className="rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#535766]">
            {setupHint || "Add this secret to your authenticator app, then enter the 6-digit code it shows."}
          </p>
          <TotpSetupDetails secret={setupSecret} uri={setupUri} />
          <div>
            <label className={labelClass} htmlFor="admin-setup-code">
              6-digit code from the app
            </label>
            <input
              id="admin-setup-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              className={fieldClass}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="123456"
              maxLength={6}
              required
            />
          </div>
          {error ? (
            <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <ShieldCheck size={16} aria-hidden />}
            {busy ? "Checking…" : "Confirm and sign in"}
          </button>
        </form>
      ) : null}

      {mfaToken ? (
        <form onSubmit={submitCode} className="mt-4 space-y-3.5" noValidate>
          <p className="rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#535766]">
            {mfaHint || "Password accepted. Enter your code to finish signing in. It stays valid for five minutes."}
          </p>
          <div>
            <label className={labelClass} htmlFor="admin-mfa-code">
              {mfaMethod === "TOTP" ? "Authenticator or recovery code" : "Mobile or recovery code"}
            </label>
            <input
              id="admin-mfa-code"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              className={fieldClass}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 9))}
              placeholder={mfaMethod === "TOTP" ? "123456 or AB12-CD34" : "123456"}
              maxLength={9}
              required
            />
          </div>
          {error ? (
            <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <ShieldCheck size={16} aria-hidden />}
            {busy ? "Checking…" : "Verify and sign in"}
          </button>
        </form>
      ) : null}

      <form
        onSubmit={submit}
        className="mt-4 space-y-3.5"
        noValidate
        aria-hidden={Boolean(mfaToken || setupToken || recoveryCodes.length)}
        hidden={Boolean(mfaToken || setupToken || recoveryCodes.length)}
      >
        <div>
          <label className={labelClass} htmlFor="admin-email">
            Email or mobile number
          </label>
          <input
            id="admin-email"
            type="text"
            autoComplete="username"
            className={fieldClass}
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            placeholder="owner@example.com or 01712345678"
            maxLength={254}
            required
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="admin-password">
            Password
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            className={fieldClass}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Your private password"
            maxLength={200}
            required
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <KeyRound size={16} aria-hidden />}
          {busy ? "Signing in…" : "Sign in to admin console"}
        </button>
      </form>

      {!mfaToken && !setupToken && !recoveryCodes.length && googleClientId ? (
        <div className="mt-4">
          <div className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[.12em] text-[#5F636E]">
            <span className="h-px flex-1 bg-[#EAEAEC]" />
            or
            <span className="h-px flex-1 bg-[#EAEAEC]" />
          </div>
          <div ref={googleButtonRef} className="mt-3 flex min-h-[40px] justify-center" />
          <p className="mt-2 text-center text-[10.5px] leading-4 text-[#5F636E]">
            Only Google accounts already linked to an active ANAN admin account can sign in. Google sign-in still follows the 2FA policy.
          </p>
        </div>
      ) : null}
    </section>
  );
}
