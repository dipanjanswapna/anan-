"use client";

import Link from "next/link";
import { CheckCircle2, LoaderCircle, MailCheck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthLayout } from "@/components/auth-layout";

export default function VerifyEmailPage() {
  const [state, setState] = useState<"checking" | "missing" | "success" | "error">("checking");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setState("missing");
      return;
    }
    fetch("/api/auth/password/email/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        if (!response.ok) {
          setMessage(data.message ?? "This verification link is invalid or has expired.");
          setState("error");
          return;
        }
        setMessage(data.message ?? "Your email address is verified.");
        setState("success");
      })
      .catch(() => {
        setMessage("We could not verify your email. Please try again.");
        setState("error");
      });
  }, []);

  return (
    <AuthLayout deliveryDetail="Secure email verification" heading="Verify your email address." subheading="Confirm your email so ANAN can use it for security and recovery.">
      <div className="auth-card commerce-rise rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7">
        {state === "checking" ? (
          <p className="flex items-center gap-2 text-[12.5px] text-[#535766]"><LoaderCircle size={15} className="animate-spin" aria-hidden /> Checking your verification link…</p>
        ) : state === "missing" ? (
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#C21847]"><MailCheck size={14} aria-hidden /> Check your email</p>
            <p className="mt-2 text-[12.5px] leading-6 text-[#535766]">
              Open the verification link we sent to your email address. You can ask for a new link from Account → Account security after signing in.
            </p>
            <Link href="/account/security" className="cta-primary mt-4 inline-flex h-11 items-center justify-center px-4 text-[11px]">Account security</Link>
          </div>
        ) : state === "success" ? (
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#037A61]"><CheckCircle2 size={14} aria-hidden /> Email verified</p>
            <p className="mt-2 text-[13px] leading-6 text-[#282C3F]">{message}</p>
            <Link href="/account" className="cta-primary mt-4 inline-flex h-11 items-center justify-center px-4 text-[11px]">Go to your account</Link>
          </div>
        ) : (
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#FF5722]"><XCircle size={14} aria-hidden /> Verification failed</p>
            <p className="mt-2 rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]">{message}</p>
            <p className="mt-3 text-[11.5px] leading-5 text-[#535766]">Sign in and open Account → Account security to send a new verification link.</p>
            <Link href="/login" className="cta-primary mt-4 inline-flex h-11 items-center justify-center px-4 text-[11px]">Sign in</Link>
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
