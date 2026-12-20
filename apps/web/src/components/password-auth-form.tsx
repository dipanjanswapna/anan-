"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, ShieldCheck, Smartphone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "@/components/toast";

type Mode = "signin" | "signup";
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
  "h-12 w-full rounded-xl border border-[#D4D5D9] bg-white px-4 text-[14px] text-[#282C3F] outline-none transition placeholder:text-[#9CA3AF] focus:border-[#FF3F6C] focus:ring-4 focus:ring-[#FF3F6C]/10";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";
const errorText = "mt-1.5 text-[11.5px] font-semibold text-[#FF5722]";
const noticeClass = "rounded-[4px] border border-[#FFD9E2] bg-[#FFF0F4] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#282C3F]";
const errorClass = "rounded-xl border border-[#FFD4C7] bg-[#FFF6F3] px-4 py-3 text-[12px] leading-5 text-[#FF5722]";

const homeFor = (role: string, nextPath: string) => {
  if (nextPath && nextPath !== "/account" && nextPath !== "/") return nextPath;
  if (role === "SELLER") return "/seller/dashboard";
  if (role === "ADMIN" || role === "STAFF") return "/admin";
  return "/account";
};

function passwordChecks(value: string) {
  return [
    { label: "At least 12 characters", ok: value.length >= 12 },
    { label: "Upper and lower case letters", ok: /[a-z]/.test(value) && /[A-Z]/.test(value) },
    { label: "At least one number", ok: /\d/.test(value) },
    { label: "At least one symbol", ok: /[^A-Za-z0-9]/.test(value) },
  ];
}

export function PasswordAuthForm({
  mode,
  nextPath = "/account",
  workspace = "CUSTOMER",
}: {
  mode: Mode;
  nextPath?: string;
  workspace?: Workspace;
  smsEnabled?: boolean;
}) {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity>("email");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [mfaToken, setMfaToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const checks = passwordChecks(password);
  const strength = checks.filter((check) => check.ok).length;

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
    const emailOnly = mode === "signup" || identity === "email";
    if (emailOnly ? !isValidEmail(identifier.trim()) : !isValidPhone(normalizePhone(identifier))) {
      errors.identifier = emailOnly ? "Enter a valid email address." : "Enter a valid Bangladeshi mobile number, for example 01712345678.";
    }
    if (password.length < 12) errors.password = "Use at least 12 characters with upper case, lower case, a number and a symbol.";
    else if (checks.some((check) => !check.ok)) errors.password = "Use upper case, lower case, a number and a symbol.";
    if (mode === "signup" && confirmPassword !== password) errors.confirmPassword = "Both passwords must match.";
    if (mode === "signup" && !accepted) errors.terms = "Please accept the terms and privacy notice to create an account.";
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
          rememberDevice,
        });
        if (!response.ok) throw new Error(String(data.message ?? "Sign-in failed."));
        if (data.mfaRequired === true && typeof data.mfaChallengeToken === "string") {
          setMfaToken(data.mfaChallengeToken);
          setMfaCode("");
          setNotice(String(data.message ?? "Enter the code from your authenticator app."));
          return;
        }
        const user = data.user as { role?: string } | undefined;
        window.dispatchEvent(new Event("anan:auth-changed"));
        router.push(homeFor(user?.role ?? "", nextPath));
        router.refresh();
        return;
      }
      const { response, data } = await post("signup", {
        name: name.trim(),
        email: identifier.trim(),
        password,
      });
      if (!response.ok) throw new Error(String(data.message ?? "We could not create your account."));
      toast("Account created");
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.push(nextPath === "/account" ? "/account/security" : nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(event: FormEvent) {
    event.preventDefault();
    setError("");
    const candidate = mfaCode.trim().toUpperCase();
    if (!/^\d{6}$/.test(candidate) && !/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(candidate)) {
      setFieldErrors({ mfa: "Enter the 6-digit code or an XXXX-XXXX recovery code." });
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const { response, data } = await post("login/mfa", {
        challengeToken: mfaToken,
        code: candidate,
      });
      if (!response.ok) throw new Error(String(data.message ?? "That code could not be verified."));
      const user = data.user as { role?: string } | undefined;
      window.dispatchEvent(new Event("anan:auth-changed"));
      router.push(homeFor(user?.role ?? "", nextPath));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const heading = mode === "signin" ? "Welcome back." : "Create your account.";
  const submitLabel = mode === "signin" ? "Sign in" : "Create account";

  if (mfaToken) {
    return (
      <div className="auth-card commerce-rise rounded-2xl border border-[#EAEAEC] bg-white p-6 shadow-[0_10px_40px_-10px_rgba(40,44,63,0.15)] sm:p-8">
        <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]">
          <ShieldCheck size={12} aria-hidden /> Two-factor verification
        </p>
        <h2 className="mt-2 text-[19px] font-extrabold tracking-[-.01em] text-[#282C3F]">Enter your code</h2>
        <form onSubmit={submitMfa} className="mt-4 space-y-3.5" noValidate>
          {notice ? <p className={noticeClass}>{notice}</p> : null}
          <div>
            <label className={label} htmlFor="mfa-code">Authenticator code or recovery code</label>
            <input
              id="mfa-code"
              inputMode="text"
              autoComplete="one-time-code"
              maxLength={9}
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value)}
              className="h-14 w-full rounded-[4px] border border-[#D4D5D9] bg-white text-center text-[20px] font-bold tracking-[.35em] text-[#282C3F] outline-none focus:border-[#FF3F6C]"
              placeholder="000000"
            />
            {fieldErrors.mfa ? <p className={errorText}>{fieldErrors.mfa}</p> : null}
            <p className="mt-1.5 text-[11px] leading-5 text-[#535766]">
              Lost your authenticator? Enter one unused recovery code (XXXX-XXXX). Each code works once.
            </p>
          </div>
          {error ? <p role="alert" className={errorClass}>{error}</p> : null}
          <button type="submit" disabled={busy} className="h-12 w-full rounded-xl bg-[#FF3F6C] text-[13px] font-bold uppercase tracking-[.06em] text-white shadow-[0_4px_14px_0_rgba(255,63,108,0.35)] transition hover:bg-[#E83560] disabled:opacity-45 disabled:cursor-not-allowed">
            {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
            {busy ? "Verifying…" : "Verify and sign in"}
          </button>
          <button
            type="button"
            onClick={() => { setMfaToken(""); setError(""); setNotice(""); }}
            className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.05em] text-[#535766]"
          >
            <ArrowLeft size={13} aria-hidden /> Back to sign in
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="auth-card commerce-rise rounded-2xl border border-[#EAEAEC] bg-white p-6 shadow-[0_10px_40px_-10px_rgba(40,44,63,0.15)] sm:p-8">
      <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#5F636E]">{heading}</p>
      <p className="mt-2 text-[14px] font-extrabold tracking-[-.01em] text-[#282C3F]">
        {mode === "signin" ? "Sign in securely to your ANAN account." : "Sign up with your email address."}
      </p>

      <form onSubmit={submit} className="mt-4 space-y-3.5" noValidate>
        {mode === "signin" ? (
          <>
            <p className={label}>Sign in with</p>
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
          </>
        ) : null}

        {mode === "signup" ? (
          <div>
            <label className={label} htmlFor="pw-name">Full name</label>
            <input id="pw-name" className={field} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={100} placeholder="e.g. Ayesha Rahman" />
            {fieldErrors.name ? <p className={errorText}>{fieldErrors.name}</p> : null}
          </div>
        ) : null}

        <div>
          <label className={label} htmlFor="pw-identifier">{identity === "email" || mode === "signup" ? "Email address" : "Mobile number"}</label>
          <input
            id="pw-identifier"
            type={identity === "email" || mode === "signup" ? "email" : "tel"}
            inputMode={identity === "email" || mode === "signup" ? "email" : "tel"}
            autoComplete={identity === "email" || mode === "signup" ? "email" : "tel"}
            className={field}
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            placeholder={identity === "email" || mode === "signup" ? "you@example.com" : "01712345678"}
            maxLength={254}
          />
          {identity === "email" || mode === "signup" ? (
            <p className="mt-1.5 text-[10.5px] leading-4 text-[#5F636E]">
              {mode === "signup" ? "We will send a verification link to this address." : "Enter your email address."}
            </p>
          ) : null}
          {fieldErrors.identifier ? <p className={errorText}>{fieldErrors.identifier}</p> : null}
        </div>

        <div>
          <label className={label} htmlFor="pw-password">Password</label>
          <div className="relative">
            <input
              id="pw-password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              className={`${field} pr-11`}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              maxLength={200}
              placeholder={mode === "signin" ? "Enter your password" : "Create a strong password"}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-[4px] text-[#535766] hover:text-[#282C3F]"
            >
              {showPassword ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
            </button>
          </div>
          {mode === "signup" ? (
            <>
              <div className="mt-2 grid grid-cols-4 gap-1" aria-hidden>
                {[0, 1, 2, 3].map((index) => (
                  <span key={index} className={`h-1 rounded-full ${index < strength ? (strength === 4 ? "bg-[#03A685]" : strength >= 2 ? "bg-[#FF905A]" : "bg-[#D61C4E]") : "bg-[#EAEAEC]"}`} />
                ))}
              </div>
              <ul className="mt-2 grid gap-0.5 text-[10.5px] leading-4 text-[#535766]">
                {checks.map((check) => (
                  <li key={check.label} className={check.ok ? "text-[#037A61]" : undefined}>{check.ok ? "✓" : "○"} {check.label}</li>
                ))}
              </ul>
            </>
          ) : null}
          {fieldErrors.password ? <p className={errorText}>{fieldErrors.password}</p> : null}
        </div>

        {mode === "signup" ? (
          <>
            <div>
              <label className={label} htmlFor="pw-confirm">Confirm password</label>
              <input
                id="pw-confirm"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className={field}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                maxLength={200}
                placeholder="Re-enter your password"
              />
              {fieldErrors.confirmPassword ? <p className={errorText}>{fieldErrors.confirmPassword}</p> : null}
            </div>
            <label className="flex items-start gap-2.5 text-[11px] leading-5 text-[#535766]">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded-[2px] border-[#D4D5D9] accent-[#FF3F6C]"
              />
              <span>
                I agree to ANAN’s{" "}
                <Link href="/help#privacy" className="font-bold text-[#C21847] underline decoration-[#FFD9E2] underline-offset-2">terms and privacy notice</Link>.
              </span>
            </label>
            {fieldErrors.terms ? <p className={errorText}>{fieldErrors.terms}</p> : null}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11.5px] text-[#535766]">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(event) => setRememberDevice(event.target.checked)}
                className="h-4 w-4 rounded-[2px] border-[#D4D5D9] accent-[#FF3F6C]"
              />
              Remember this device
            </label>
            <Link href="/forgot-password" className="text-[11.5px] font-bold text-[#C21847] hover:underline">
              Forgot password?
            </Link>
          </div>
        )}

        {error ? <p role="alert" className={errorClass}>{error}</p> : null}
        {notice ? <p role="status" className={noticeClass}>{notice}</p> : null}

        <button type="submit" disabled={busy} className="h-12 w-full rounded-xl bg-[#FF3F6C] text-[13px] font-bold uppercase tracking-[.06em] text-white shadow-[0_4px_14px_0_rgba(255,63,108,0.35)] transition hover:bg-[#E83560] disabled:opacity-45 disabled:cursor-not-allowed">
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
          {busy ? "Please wait…" : submitLabel}
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11.5px] text-[#535766]">
          {mode === "signin" ? (
            <Link href="/signup" className="font-bold text-[#C21847] hover:underline">Don&apos;t have an account? Create an account</Link>
          ) : (
            <Link href="/login" className="font-bold text-[#C21847] hover:underline">Already have an account? Sign in</Link>
          )}
        </div>
      </form>

      <p className="mt-5 border-t border-[#EAEAEC] pt-4 text-[10px] leading-4 text-[#5F636E]">
        Email is used for verification, password recovery and security alerts. A mobile number is needed before your first purchase.
      </p>
    </div>
  );
}
