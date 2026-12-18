"use client";

import { useRouter } from "next/navigation";
import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";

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
 */
export function AdminPasswordForm({ nextPath = "/admin" }: { nextPath?: string }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Set when the password was accepted and a phone code is required. The
  // challenge token is kept only in memory for this sign-in attempt; it is
  // spent by the first correct code and expires in five minutes.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaMethod, setMfaMethod] = useState<string | null>(null);
  const [mfaHint, setMfaHint] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password, workspace: "ADMIN" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Sign-in failed. Check your details and password.");
      // Two-step accounts: the API accepted the password but created no
      // session yet. Show the code field and wait for the mobile code.
      if (typeof data?.mfaChallengeToken === "string") {
        setMfaToken(data.mfaChallengeToken);
        setMfaMethod(typeof data.mfaMethod === "string" ? data.mfaMethod : null);
        setMfaHint(typeof data.message === "string" ? data.message : "Password accepted. Enter your code to finish signing in.");
        setPassword("");
        return;
      }
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.replace(nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed. Check your details and password.");
      setBusy(false);
    }
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mfaToken) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password/admin/login/mfa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challengeToken: mfaToken, code: code.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "The code is wrong. Check the number again.");
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.replace(nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code is wrong. Check the number again.");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]">
        <ShieldCheck size={12} aria-hidden /> Owner and staff sign-in
      </p>
      <h2 className="mt-1.5 text-[15px] font-extrabold text-[#282C3F]">Email or mobile number and password</h2>
      <p className="mt-1 text-[11px] leading-4 text-[#5F636E]">
        Use the administrator account created by the secure seed or the admin CLI.
      </p>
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
      <form onSubmit={submit} className="mt-4 space-y-3.5" noValidate aria-hidden={Boolean(mfaToken)} hidden={Boolean(mfaToken)}>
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
    </section>
  );
}
