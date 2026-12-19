"use client";

import Link from "next/link";
import { ArrowLeft, LoaderCircle, Mail } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { AuthLayout } from "@/components/auth-layout";

const field =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password/reset/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(data.message ?? "We could not send the reset email. Try again.");
      setSent(true);
      setCooldown(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send the reset email. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout deliveryDetail="Secure account recovery" heading="Forgot your password?" subheading="No worries. We will email you a secure password reset link.">
      <div className="auth-card commerce-rise rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7">
        {sent ? (
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]">Check your email</p>
            <p className="mt-2 text-[13px] leading-6 text-[#282C3F]">
              If an account exists for this email address, we&apos;ve sent you a password reset link.
            </p>
            <p className="mt-2 text-[11.5px] leading-5 text-[#535766]">
              Please check your inbox and spam folder. The link expires in 30 minutes.
            </p>
            <p className="mt-2 text-[11.5px] leading-5 text-[#535766]">
              Didn&apos;t receive the email? You can request another link after the resend cooldown.
            </p>
            <button
              type="button"
              disabled={busy || cooldown > 0}
              onClick={(event) => void submit(event as unknown as FormEvent)}
              className="mt-4 inline-flex h-10 items-center justify-center rounded-[4px] border border-[#D4D5D9] px-4 text-[11px] font-bold uppercase tracking-[.05em] text-[#282C3F] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Send another link"}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#5F636E]">Password recovery</p>
            <p className="text-[12.5px] leading-5 text-[#535766]">
              Enter the email address linked to your ANAN account. We&apos;ll send you a secure password reset link.
            </p>
            <div>
              <label className={label} htmlFor="forgot-email">Email address</label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                className={field}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Enter your registered email"
                maxLength={254}
              />
            </div>
            {error ? <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">{error}</p> : null}
            <button type="submit" disabled={busy} className="cta-primary h-12 w-full">
              {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Mail size={16} aria-hidden />}
              {busy ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}
        <Link href="/login" className="mt-4 inline-flex items-center gap-1 text-[11.5px] font-bold text-[#C21847] hover:underline">
          <ArrowLeft size={13} aria-hidden /> Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
