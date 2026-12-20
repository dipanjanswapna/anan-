"use client";

import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, LoaderCircle, LockKeyhole } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { AuthLayout } from "@/components/auth-layout";

const field =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";

function checks(value: string) {
  return [
    { label: "At least 12 characters", ok: value.length >= 12 },
    { label: "Upper and lower case letters", ok: /[a-z]/.test(value) && /[A-Z]/.test(value) },
    { label: "At least one number", ok: /\d/.test(value) },
    { label: "At least one symbol", ok: /[^A-Za-z0-9]/.test(value) },
  ];
}

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [checking, setChecking] = useState(true);
  const [tokenError, setTokenError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const score = checks(password).filter((check) => check.ok).length;

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(value);
    if (!value) {
      setTokenError("This reset link is missing its token. Request a new link.");
      setChecking(false);
      return;
    }
    fetch("/api/auth/password/reset/validate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: value }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        if (!response.ok) setTokenError(data.message ?? "This reset link is invalid or has expired. Request a new one.");
      })
      .catch(() => setTokenError("We could not check this reset link. Try again."))
      .finally(() => setChecking(false));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (checks(password).some((check) => !check.ok)) {
      setError("Use at least 12 characters with upper case, lower case, a number and a symbol.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Both passwords must match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(data.message ?? "Your password could not be updated.");
      setDone(true);
      setPassword("");
      setConfirmPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your password could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout deliveryDetail="Secure password reset" heading="Create a new password." subheading="Choose a strong password to secure your account.">
      <div className="auth-card commerce-rise rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7">
        {checking ? (
          <p className="flex items-center gap-2 text-[12.5px] text-[#535766]"><LoaderCircle size={15} className="animate-spin" aria-hidden /> Checking your reset link…</p>
        ) : tokenError ? (
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]">Link not valid</p>
            <p role="alert" className="mt-2 rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">{tokenError}</p>
            <Link href="/forgot-password" className="cta-primary mt-4 inline-flex h-11 items-center justify-center px-4 text-[11px]">Request a new link</Link>
          </div>
        ) : done ? (
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#037A61]"><CheckCircle2 size={14} aria-hidden /> Reset complete</p>
            <p className="mt-2 text-[13px] leading-6 text-[#282C3F]">Your password has been updated successfully. Please sign in with your new password.</p>
            <Link href="/login" className="cta-primary mt-4 inline-flex h-11 items-center justify-center px-4 text-[11px]">Sign in</Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <div>
              <label className={label} htmlFor="new-password">New password</label>
              <div className="relative">
                <input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" className={`${field} pr-11`} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter new password" maxLength={200} />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-[4px] text-[#535766]">
                  {showPassword ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                </button>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1" aria-hidden>
                {[0, 1, 2, 3].map((index) => (
                  <span key={index} className={`h-1 rounded-full ${index < score ? (score === 4 ? "bg-[#03A685]" : score >= 2 ? "bg-[#FF905A]" : "bg-[#D61C4E]") : "bg-[#EAEAEC]"}`} />
                ))}
              </div>
            </div>
            <div>
              <label className={label} htmlFor="confirm-new-password">Confirm new password</label>
              <input id="confirm-new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" className={field} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter new password" maxLength={200} />
            </div>
            <p className="text-[11px] leading-5 text-[#535766]">Use a long, unique password. A password manager is recommended.</p>
            {error ? <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">{error}</p> : null}
            <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
              {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
