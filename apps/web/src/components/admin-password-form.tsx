"use client";

import { useRouter } from "next/navigation";
import { KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";

const fieldClass =
  "h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#94969F] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const labelClass = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";

/**
 * Owner and staff sign-in with a password.
 *
 * The same account works with an email address or a mobile number. Phone OTP
 * stays available below for staff who prefer it. A CUSTOMER or SELLER session
 * is refused here even when the password is correct; the API checks the role.
 */
export function AdminPasswordForm({ nextPath = "/admin" }: { nextPath?: string }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      router.replace(nextPath);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed. Check your details and password.");
      setBusy(false);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5 shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:p-7">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#E6325C]">
        <ShieldCheck size={12} aria-hidden /> Owner and staff sign-in
      </p>
      <h2 className="mt-1.5 text-[15px] font-extrabold text-[#282C3F]">Email or mobile number and password</h2>
      <p className="mt-1 text-[11px] leading-4 text-[#94969F]">
        Use the administrator account created by the secure seed or the admin CLI.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-3.5" noValidate>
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
