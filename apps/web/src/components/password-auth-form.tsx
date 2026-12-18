"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle, LockKeyhole, Mail, Smartphone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "@/components/toast";

type Mode = "signin" | "signup" | "reset";
type Identity = "email" | "phone";
type Workspace = "CUSTOMER" | "SELLER" | "ADMIN";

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

const field =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";
const errorText = "mt-1.5 text-[11.5px] font-semibold text-[#FF5722]";
const noticeClass = "rounded-[4px] border border-[#FFD9E2] bg-[#FFF0F4] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#282C3F]";
const errorClass = "rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]";

const homeFor = (role: string, nextPath: string) => {
  if (nextPath && nextPath !== "/account") return nextPath;
  if (role === "SELLER") return "/seller/dashboard";
  if (role === "ADMIN" || role === "STAFF") return "/admin";
  return "/account";
};

export function PasswordAuthForm({
  mode,
  nextPath = "/account",
  workspace = "CUSTOMER",
  smsEnabled = false,
}: {
  mode: Mode;
  nextPath?: string;
  workspace?: Workspace;
  smsEnabled?: boolean;
}) {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity>(workspace === "ADMIN" ? "email" : "phone");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<"form" | "code" | "reset">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function post(path: string, body: unknown) {
    const response = await fetch(`/api/auth/password/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    return { response, data } as { response: Response; data: Record<string, unknown> };
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (mode === "signup" && name.trim().length < 2) errors.name = "Tell us your name (at least 2 characters).";
    if (identity === "email" ? !isValidEmail(identifier.trim()) : !isValidPhone(normalizePhone(identifier))) {
      errors.identifier = identity === "email" ? "Enter a valid email address." : "Enter a valid Bangladeshi mobile number, for example 01712345678.";
    }
    if (password.length < 12) errors.password = "Use at least 12 characters with upper case, lower case, a number and a symbol.";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === "signin") {
        const { response, data } = await post("login", {
          identifier: identity === "phone" ? normalizePhone(identifier) : identifier.trim(),
          password,
          workspace,
        });
        if (!response.ok) throw new Error(String(data.message ?? "Sign-in failed."));
        const user = data.user as { role?: string } | undefined;
        window.dispatchEvent(new Event("anan:auth-changed"));
        router.push(homeFor(user?.role ?? "", nextPath));
        router.refresh();
        return;
      }
      if (mode === "signup") {
        const { response, data } = await post("signup", {
          name: name.trim(),
          ...(identity === "email" ? { email: identifier.trim() } : { phone: normalizePhone(identifier) }),
          password,
        });
        if (!response.ok) throw new Error(String(data.message ?? "We could not create your account."));
        if (identity === "phone" && (smsEnabled || data.otpSent === true)) {
          // When SMS OTP is on, a phone account verifies the number at sign-up.
          // With SMS switched off, the account is signed in immediately.
          setStep("code");
          setNotice(
            data.otpSent === true
              ? "Check your SMS for the 6-digit code. Your account is ready once the number is verified."
              : "We could not send the code. Tap ‘Send a new code’ to try again.",
          );
          return;
        }
        window.dispatchEvent(new Event("anan:auth-changed"));
        router.push("/account");
        router.refresh();
        return;
      }
      // reset — step one asks for the code
      const { response, data } = await post("reset/request", {
        identifier: identity === "email" ? identifier.trim() : normalizePhone(identifier),
      });
      if (!response.ok) throw new Error(String(data.message ?? "We could not send a reset code."));
      setStep("reset");
      setNotice(String(data.message ?? "If this number belongs to an account, a code has been sent."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(code)) {
      setFieldErrors({ code: "Enter the 6-digit code from your SMS." });
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      if (mode === "signup") {
        const { response, data } = await post("phone/verify", { code });
        if (!response.ok) throw new Error(String(data.message ?? "That code could not be verified."));
        window.dispatchEvent(new Event("anan:auth-changed"));
        router.push("/account");
        router.refresh();
        return;
      }
      const { response, data } = await post("reset", {
        identifier: identity === "email" ? identifier.trim() : normalizePhone(identifier),
        code,
        newPassword,
      });
      if (!response.ok) throw new Error(String(data.message ?? "Your password could not be changed."));
      setStep("form");
      setPassword("");
      setNewPassword("");
      setCode("");
      setNotice("Your password is changed. Sign in with the new password.");
      toast("Password updated");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const heading = mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Reset password";
  const submitLabel = mode === "signin" ? "Sign in" : mode === "signup" ? "Create my account" : "Send reset code";

  return (
    <div className="auth-card rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7 commerce-rise">
      <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#5F636E]">{heading}</p>

      {step === "code" ? (
        <form onSubmit={submitCode} className="mt-4 space-y-3.5" noValidate>
          <p className={noticeClass}>Code sent to the mobile number on <strong>{identity === "email" ? identifier.trim() : normalizePhone(identifier)}</strong>.</p>
          <div>
            <label className={label} htmlFor="pw-code">6-digit code</label>
            <input
              id="pw-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              className="h-14 w-full rounded-[4px] border border-[#D4D5D9] text-center text-[20px] font-bold tracking-[.45em] text-[#282C3F] outline-none focus:border-[#FF3F6C]"
              placeholder="000000"
            />
            {fieldErrors.code ? <p className={errorText}>{fieldErrors.code}</p> : null}
          </div>
          {notice ? <p role="status" className={noticeClass}>{notice}</p> : null}
          {error ? <p role="alert" className={errorClass}>{error}</p> : null}
          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
            {busy ? "Verifying…" : "Verify number"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setError("");
              setBusy(true);
              try {
                const { response, data } = await post("phone/request", {});
                if (!response.ok) throw new Error(String(data.message ?? "We could not send a new code."));
                setNotice("A new code is on its way. Check your SMS.");
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "We could not send a new code.");
              } finally {
                setBusy(false);
              }
            }}
            className="w-full text-[11px] font-bold uppercase tracking-[.05em] text-[#C21847]"
          >
            Send a new code
          </button>
        </form>
      ) : step === "reset" ? (
        <form onSubmit={submitCode} className="mt-4 space-y-3.5" noValidate>
          {notice ? <p className={noticeClass}>{notice}</p> : null}
          <div>
            <label className={label} htmlFor="reset-code">6-digit code</label>
            <input
              id="reset-code"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              className="h-14 w-full rounded-[4px] border border-[#D4D5D9] text-center text-[20px] font-bold tracking-[.45em] text-[#282C3F] outline-none focus:border-[#FF3F6C]"
              placeholder="000000"
            />
          </div>
          <div>
            <label className={label} htmlFor="reset-password">New password</label>
            <input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              className={field}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </div>
          {error ? <p role="alert" className={errorClass}>{error}</p> : null}
          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
            {busy ? "Saving…" : "Set new password"}
          </button>
          <button
            type="button"
            onClick={() => { setStep("form"); setError(""); setNotice(""); }}
            className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.05em] text-[#535766]"
          >
            <ArrowLeft size={13} aria-hidden /> Back to sign in
          </button>
        </form>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3.5" noValidate>
          <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Sign-in identity">
            <button
              type="button"
              role="tab"
              aria-selected={identity === "email"}
              onClick={() => { setIdentity("email"); setFieldErrors({}); }}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-[4px] border text-[11px] font-bold uppercase tracking-[.05em] ${identity === "email" ? "border-[#282C3F] bg-[#282C3F] text-white" : "border-[#D4D5D9] text-[#535766]"}`}
            >
              <Mail size={13} aria-hidden /> Email
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={identity === "phone"}
              onClick={() => { setIdentity("phone"); setFieldErrors({}); }}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-[4px] border text-[11px] font-bold uppercase tracking-[.05em] ${identity === "phone" ? "border-[#282C3F] bg-[#282C3F] text-white" : "border-[#D4D5D9] text-[#535766]"}`}
            >
              <Smartphone size={13} aria-hidden /> Mobile
            </button>
          </div>

          {mode === "signup" ? (
            <div>
              <label className={label} htmlFor="pw-name">Full name</label>
              <input id="pw-name" className={field} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={100} />
              {fieldErrors.name ? <p className={errorText}>{fieldErrors.name}</p> : null}
            </div>
          ) : null}

          <div>
            <label className={label} htmlFor="pw-identifier">{identity === "email" ? "Email address" : "Mobile number"}</label>
            <input
              id="pw-identifier"
              type={identity === "email" ? "email" : "tel"}
              inputMode={identity === "email" ? "email" : "tel"}
              autoComplete={identity === "email" ? "email" : "tel"}
              className={field}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder={identity === "email" ? "you@example.com" : "01712345678"}
              maxLength={254}
            />
            {fieldErrors.identifier ? <p className={errorText}>{fieldErrors.identifier}</p> : null}
          </div>

          {mode !== "reset" ? (
            <div>
              <label className={label} htmlFor="pw-password">Password</label>
              <input
                id="pw-password"
                type="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                className={field}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                maxLength={200}
              />
              {fieldErrors.password ? <p className={errorText}>{fieldErrors.password}</p> : null}
            </div>
          ) : null}

          {error ? <p role="alert" className={errorClass}>{error}</p> : null}
          {notice ? <p role="status" className={noticeClass}>{notice}</p> : null}

          <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
            {busy ? "Please wait…" : submitLabel}
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11.5px] text-[#535766]">
            {mode === "signin" ? (
              <>
                <Link href="/signup" className="font-bold text-[#C21847] hover:underline">Create an account</Link>
                {smsEnabled ? (
                  <Link href="/login/reset" className="font-bold text-[#C21847] hover:underline">Forgot password?</Link>
                ) : null}
              </>
            ) : mode === "signup" ? (
              <Link href="/login" className="font-bold text-[#C21847] hover:underline">Already have an account? Sign in</Link>
            ) : (
              <Link href="/login" className="font-bold text-[#C21847] hover:underline">Back to sign in</Link>
            )}
          </div>
        </form>
      )}

      <p className="mt-5 border-t border-[#EAEAEC] pt-4 text-[10px] leading-4 text-[#5F636E]">
        One account works with both email and mobile number. {smsEnabled ? "A verified mobile number" : "A mobile number"} is required before your first purchase.
      </p>
    </div>
  );
}
