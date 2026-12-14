"use client";

import { useEffect, useState } from "react";

/**
 * Email ownership proof (Item 7). The signed-in user asks the API to email a
 * one-time link; opening `/account/security?token=…` calls
 * POST /api/auth/password/email/verify, which spends the token once and marks
 * the address verified. Until then the section shows UNVERIFIED with a
 * "Send verification email" button, so the state is visible instead of silent.
 */
export function EmailVerificationSection({
  email,
  emailVerified,
  onVerified,
}: {
  email: string | null;
  emailVerified: boolean;
  onVerified: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/auth/password/email/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        if (cancelled) return;
        if (!response.ok) {
          setError(data.message ?? "This verification link is invalid or has expired. Ask for a new one.");
          return;
        }
        setMessage(data.message ?? "Your email address is verified.");
        onVerified();
        // Remove the token from the URL so it cannot be reused by accident.
        const url = new URL(window.location.href);
        url.searchParams.delete("token");
        window.history.replaceState({}, "", `${url.pathname}${url.search}`);
      } catch {
        if (!cancelled) setError("We could not verify your email. Please try again.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // onVerified identity changes on every load; run once for the landing token.
  }, []);

  async function requestLink() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/auth/password/email/verify/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) {
        setError(data.message ?? "We could not send the verification email. Please try again.");
        return;
      }
      setMessage(data.message ?? "We sent a verification link to your email address. It works for one hour.");
    } catch {
      setError("We could not send the verification email. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!email) return null;

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
      <h2 className="text-[14px] font-extrabold text-[#282C3F]">Email verification</h2>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[12.5px] text-[#535766]">
          {email}{" "}
          <span
            className={`ml-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${
              emailVerified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
            }`}
          >
            {emailVerified ? "VERIFIED" : "UNVERIFIED"}
          </span>
        </p>
        {!emailVerified ? (
          <button
            type="button"
            onClick={() => void requestLink()}
            disabled={busy}
            className="shrink-0 rounded-[4px] bg-[#C21847] px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-60"
          >
            {busy ? "Sending…" : "Send verification email"}
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-[11.5px] leading-5 text-[#535766]">
        A verified email proves you own this address. It is required before ANAN uses it for recovery or order
        updates.
      </p>
      {message ? <p className="mt-2 text-[12px] font-bold text-emerald-700">{message}</p> : null}
      {error ? <p className="mt-2 text-[12px] font-bold text-red-600">{error}</p> : null}
    </section>
  );
}
