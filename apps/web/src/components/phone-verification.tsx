"use client";

import { Check, LoaderCircle, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

const field =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";
const errorText = "mt-1.5 text-[11.5px] font-semibold text-[#FF5722]";

async function post(path: string, body: unknown) {
  const response = await fetch(`/api/auth/password/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { response, data } as { response: Response; data: Record<string, unknown> };
}

/**
 * Prove the saved mobile number with a one-time code.
 *
 * The server decides whether a code is needed. This panel only collects it, and
 * calls `onVerified` so the caller can retry the action that was refused.
 */
export function PhoneVerificationPanel({
  phone,
  onVerified,
  title = "Verify your mobile number",
  detail = "A verified mobile number is required before you can place an order.",
}: {
  phone?: string | null;
  onVerified?: () => void;
  title?: string;
  detail?: string;
}) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setInterval(() => setResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resendIn]);

  async function send() {
    setBusy(true);
    setError("");
    try {
      const { response, data } = await post("phone/request", {});
      if (!response.ok) throw new Error(String(data.message ?? "We could not send a code."));
      setSent(true);
      setResendIn(60);
      setNotice(String(data.message ?? "If this number can receive messages, a code is on its way."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send a code.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from your SMS.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { response, data } = await post("phone/verify", { code });
      if (!response.ok) throw new Error(String(data.message ?? "That code could not be verified."));
      setNotice(String(data.message ?? "Your number is verified."));
      onVerified?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#ffe0e8] bg-white p-4 sm:p-5">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]">
        <ShieldCheck size={12} aria-hidden /> Phone verification
      </p>
      <h2 className="mt-1.5 text-[14px] font-extrabold text-[#282C3F]">{title}</h2>
      <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">{detail}</p>
      <p className="mt-2 flex items-center gap-1.5 text-[12px] font-bold text-[#282C3F]">
        <Smartphone size={13} aria-hidden /> {phone ?? "the number on your account"}
      </p>

      {!phone ? (
        // An account with only an email has no number to prove yet. Send the
        // shopper to the security page where a number can be added safely.
        <a href="/account/security" className="cta-primary mt-3 flex h-11 w-full items-center justify-center">
          Add a mobile number first
        </a>
      ) : !sent ? (
        <button type="button" onClick={() => void send()} disabled={busy} className="cta-primary mt-3 h-11 w-full">
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Smartphone size={16} aria-hidden />}
          {busy ? "Sending…" : "Send verification code"}
        </button>
      ) : (
        <form onSubmit={verify} className="mt-3 space-y-3" noValidate>
          <div>
            <label className={label} htmlFor="verify-code">6-digit code</label>
            <input
              id="verify-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              className={field}
              placeholder="000000"
            />
          </div>
          <button type="submit" disabled={busy} className="cta-primary h-11 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />}
            {busy ? "Verifying…" : "Verify number"}
          </button>
          <button
            type="button"
            disabled={resendIn > 0 || busy}
            onClick={() => void send()}
            className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.05em] text-[#C21847] disabled:text-[#5F636E]"
          >
            <RefreshCw size={12} aria-hidden /> {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
          </button>
        </form>
      )}

      {error ? <p role="alert" className={errorText}>{error}</p> : null}
      {notice ? <p role="status" className="mt-2 text-[11.5px] leading-5 text-[#535766]">{notice}</p> : null}
    </section>
  );
}

/** Save a new number. The new number starts unverified, so a purchase asks for a code again. */
export function ChangePhoneForm({
  currentPhone,
  hasPassword = true,
  onSaved,
}: {
  currentPhone?: string | null;
  hasPassword?: boolean;
  onSaved?: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { response, data } = await post("phone/change", hasPassword ? { phone, password } : { phone });
      if (!response.ok) throw new Error(String(data.message ?? "We could not save this number."));
      setPhone("");
      setPassword("");
      setNotice(String(data.message ?? "Number saved. Verify it before your next purchase."));
      onSaved?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not save this number.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="text-[14px] font-extrabold text-[#282C3F]">{currentPhone ? "Change mobile number" : "Add mobile number"}</h2>
      <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">
        {currentPhone ? `Current number: ${currentPhone}. ` : ""}A verified mobile number is required before your first purchase. The new number must be verified with a code before your next order.
      </p>
      <form onSubmit={submit} className="mt-3 space-y-3" noValidate>
        <div>
          <label className={label} htmlFor="change-phone">Mobile number</label>
          <input id="change-phone" type="tel" inputMode="tel" className={field} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="01712345678" />
        </div>
        {hasPassword ? (
          <div>
            <label className={label} htmlFor="change-phone-password">Password</label>
            <input
              id="change-phone-password"
              type="password"
              autoComplete="current-password"
              className={field}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
        ) : (
          <p className="text-[11px] leading-4 text-[#535766]">
            You sign in with Google, so no password is needed to add your number. We will send a 6-digit code to verify it.
          </p>
        )}
        {error ? <p role="alert" className={errorText}>{error}</p> : null}
        {notice ? <p role="status" className="text-[11.5px] leading-5 text-[#535766]">{notice}</p> : null}
        <button type="submit" disabled={busy} className="cta-primary h-11 w-full">
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : null}
          {busy ? "Saving…" : "Save number"}
        </button>
      </form>
    </section>
  );
}
