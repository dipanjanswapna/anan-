"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, LoaderCircle, LockKeyhole, MessageSquareText, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

type Mode = "signin" | "signup" | "admin";
type Step = "details" | "code";

const normalizePhone = (value: string) => {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("+880")) return digits;
  if (digits.startsWith("880")) return `+${digits}`;
  if (digits.startsWith("01")) return `+88${digits}`;
  if (digits.startsWith("1")) return `+880${digits}`;
  return digits;
};
const isValidPhone = (value: string) => /^\+8801[3-9]\d{8}$/.test(value);
const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

const fieldClass =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const labelClass = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";
const errorTextClass = "mt-1.5 text-[11.5px] font-semibold text-[#FF5722]";

export function CustomerAuthForm({ mode, nextPath = "/account" }: { mode: Mode; nextPath?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("details");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<{ phone?: string; name?: string; email?: string; terms?: string; code?: string }>({});

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setInterval(() => setResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resendIn]);

  const purpose = mode === "signup" ? "CUSTOMER_SIGNUP" : mode === "admin" ? "ADMIN_LOGIN" : "CUSTOMER_LOGIN";

  function validateDetails() {
    const errors: typeof fieldErrors = {};
    const normalized = normalizePhone(phone);
    if (!isValidPhone(normalized)) errors.phone = "Enter a valid Bangladeshi mobile number, for example 01712345678.";
    if (mode === "signup") {
      if (name.trim().length < 2) errors.name = "Tell us your name (at least 2 characters).";
      if (!isValidEmail(email.trim())) errors.email = "Enter a valid email address so we can reach you.";
      if (!accepted) errors.terms = "Please accept the terms and privacy notice to create an account.";
    }
    setFieldErrors(errors);
    return { errors, normalized };
  }

  async function requestCode(targetPhone = normalizePhone(phone)) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: targetPhone, purpose }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "We could not send a verification code.");
      setPhone(targetPhone);
      setStep("code");
      setResendIn(60);
      setNotice(data.message || "If this number can receive messages, a code is on its way.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send a verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { errors, normalized } = validateDetails();
    if (Object.keys(errors).length) return;
    await requestCode(normalized);
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setFieldErrors({ code: "Enter the 6-digit code from your SMS." });
      return;
    }
    setFieldErrors({});
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: normalizePhone(phone), purpose, code }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "That code could not be verified.");

      if (mode === "signup") {
        const profile = await fetch("/api/account/me", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: name.trim(), email: email.trim() }),
        });
        if (!profile.ok) {
          const payload = await profile.json().catch(() => ({}));
          setError(payload.message || "Your number is verified but we could not save your profile. Update it from your account.");
          setNotice("Your mobile number is verified. You can finish your profile in your account.");
          setBusy(false);
          return;
        }
      }

      setNotice(mode === "admin" ? "Verified. Opening the admin console…" : "You are signed in. Taking you to your account…");
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.push(nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code could not be verified.");
      setBusy(false);
    }
  }

  const codeLabel = mode === "signup" ? "Verify & create account" : mode === "admin" ? "Verify & open admin console" : "Verify & sign in";

  return (
    <div className="auth-card rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7 commerce-rise">
      <div className="flex items-center gap-2" aria-hidden>
        <span
          className={`grid h-6 w-6 place-items-center rounded-full text-[10.5px] font-extrabold ${
            step === "details" ? "bg-[#D61C4E] text-white" : "bg-[#FFF0F4] text-[#C21847]"
          } transition-all duration-300`}
        >
          {step === "code" ? <Check size={12} /> : "1"}
        </span>
        <span className={`h-px flex-1 transition-colors duration-300 ${step === "code" ? "bg-[#D61C4E]" : "bg-[#EAEAEC]"}`} />
        <span
          className={`grid h-6 w-6 place-items-center rounded-full text-[10.5px] font-extrabold transition-all duration-300 ${
            step === "code" ? "bg-[#D61C4E] text-white" : "bg-[#F5F5F6] text-[#5F636E]"
          }`}
        >
          2
        </span>
      </div>
      <p className="mt-2 text-[10px] font-bold uppercase tracking-[.14em] text-[#5F636E]">
        {step === "details" ? "Mobile verification" : "Enter your code"}
      </p>

      {step === "details" ? (
        <form onSubmit={submitDetails} className="mt-4 space-y-3.5" noValidate>
          {mode === "signup" ? (
            <>
              <div>
                <label className={labelClass} htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  className={fieldClass}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  placeholder="e.g. Ayesha Rahman"
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
                  maxLength={100}
                />
                {fieldErrors.name ? <p id="auth-name-error" className={errorTextClass}>{fieldErrors.name}</p> : null}
              </div>
              <div>
                <label className={labelClass} htmlFor="auth-email">Email address</label>
                <input
                  id="auth-email"
                  type="email"
                  className={fieldClass}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
                  maxLength={160}
                />
                {fieldErrors.email ? <p id="auth-email-error" className={errorTextClass}>{fieldErrors.email}</p> : null}
              </div>
            </>
          ) : null}

          <div>
            <label className={labelClass} htmlFor="auth-phone">Mobile number</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 flex -translate-y-1/2 items-center gap-2 text-[12px] font-bold text-[#535766]">
                BD
                <span className="h-4 w-px bg-[#EAEAEC]" aria-hidden />
              </span>
              <input
                id="auth-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className={`${fieldClass} pl-14`}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="01712345678"
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? "auth-phone-error" : "auth-phone-hint"}
                maxLength={20}
              />
            </div>
            {fieldErrors.phone ? (
              <p id="auth-phone-error" className={errorTextClass}>{fieldErrors.phone}</p>
            ) : (
              <p id="auth-phone-hint" className="mt-1.5 text-[10.5px] leading-4 text-[#5F636E]">
                Bangladeshi numbers only. We will text a 6-digit code — no password needed.
              </p>
            )}
          </div>

          {mode === "signup" ? (
            <div>
              <label className="flex items-start gap-2.5 text-[11px] leading-5 text-[#535766]">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(event) => setAccepted(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded-[2px] border-[#D4D5D9] accent-[#FF3F6C]"
                  aria-invalid={Boolean(fieldErrors.terms)}
                />
                <span>
                  I agree to ANAN’s{" "}
                  <Link href="/help#privacy" className="font-bold text-[#C21847] underline decoration-[#FFD9E2] underline-offset-2">
                    terms and privacy notice
                  </Link>{" "}
                  and to receive my verification code by SMS.
                </span>
              </label>
              {fieldErrors.terms ? <p className={errorTextClass}>{fieldErrors.terms}</p> : null}
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="rounded-[4px] border border-[#FFD9E2] bg-[#FFF0F4] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#282C3F]">
              {notice}
            </p>
          ) : null}

          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <MessageSquareText size={16} aria-hidden />}
            {busy ? "Sending code…" : "Send verification code"}
          </button>

          <p className="pt-1 text-center text-[11.5px] text-[#535766]">
            {mode === "signin" ? (
              <>New to ANAN? <Link href="/signup" className="font-bold text-[#C21847] hover:underline">Create an account</Link></>
            ) : mode === "signup" ? (
              <>Already have an account? <Link href="/login" className="font-bold text-[#C21847] hover:underline">Sign in</Link></>
            ) : (
              <>Approved seller? <Link href="/seller/login" className="font-bold text-[#C21847] hover:underline">Seller sign in</Link></>
            )}
          </p>
        </form>
      ) : (
        <form onSubmit={submitCode} className="mt-4 space-y-3.5" noValidate>
          <div className="rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-3.5 py-3 text-[11.5px] leading-5 text-[#535766]">
            Code sent to <strong className="font-bold text-[#282C3F]">{phone}</strong>.
          </div>
          <div>
            <label className={labelClass} htmlFor="auth-code">6-digit verification code</label>
            <input
              id="auth-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              aria-invalid={Boolean(fieldErrors.code)}
              aria-describedby={fieldErrors.code ? "auth-code-error" : undefined}
              className="h-14 w-full rounded-[4px] border border-[#D4D5D9] bg-white text-center text-[20px] font-bold tracking-[.45em] text-[#282C3F] outline-none transition placeholder:text-[#D4D5D9] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]"
            />
            {fieldErrors.code ? <p id="auth-code-error" className={errorTextClass}>{fieldErrors.code}</p> : null}
          </div>

          {error ? (
            <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="rounded-[4px] border border-[#FFD9E2] bg-[#FFF0F4] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#282C3F]">
              {notice}
            </p>
          ) : null}

          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
            {busy ? "Verifying…" : codeLabel}
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setStep("details");
                setCode("");
                setError("");
                setNotice("");
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.05em] text-[#535766] hover:text-[#C21847]"
            >
              <ArrowLeft size={13} aria-hidden /> Change number
            </button>
            <button
              type="button"
              disabled={resendIn > 0 || busy}
              onClick={() => void requestCode()}
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.05em] text-[#C21847] disabled:text-[#5F636E]"
            >
              <RefreshCw size={12} aria-hidden />
              {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
            </button>
          </div>
        </form>
      )}

      <p className="mt-5 flex items-start gap-2 border-t border-[#EAEAEC] pt-4 text-[10px] leading-4 text-[#5F636E]">
        <ShieldCheck size={13} className="mt-px shrink-0 text-[#03A685]" aria-hidden />
        Codes expire after 5 minutes. Requests are rate-limited to protect your number.
      </p>
    </div>
  );
}
