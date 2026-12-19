"use client";

import { FormEvent, useState } from "react";
import { CheckCircle2, LoaderCircle, ShieldCheck } from "lucide-react";

type Category = { id: string; nameEn: string; slug: string; level?: number };
type PublicConfig = {
  enabled: boolean;
  available: boolean;
  phoneRequired: boolean;
  otpEnabled: boolean;
  waitingListEnabled: boolean;
  message: string;
} | null;

type Props = {
  config?: PublicConfig;
  categories?: Category[];
};

type FormState = {
  contactName: string;
  email: string;
  phone: string;
  storeName: string;
  businessType: string;
  businessCategorySlug: string;
  message: string;
  password: string;
  confirmPassword: string;
};

const initialForm: FormState = {
  contactName: "",
  email: "",
  phone: "",
  storeName: "",
  businessType: "",
  businessCategorySlug: "",
  message: "",
  password: "",
  confirmPassword: "",
};

const normalizePhone = (value: string) => {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("+880")) return digits;
  if (digits.startsWith("880")) return `+${digits}`;
  if (digits.startsWith("01")) return `+88${digits}`;
  if (digits.startsWith("1")) return `+880${digits}`;
  return digits;
};
const isValidPhone = (value: string) => /^\+8801[3-9]\d{8}$/.test(value);

const fieldClass = "mt-2 h-12 w-full rounded-xl border border-[#e8e2f0] bg-white px-4 text-sm text-[#282C3F] outline-none transition placeholder:text-[#aaa1b5] focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

export function SellerApplicationForm({ config, categories = [] }: Props) {
  const [form, setForm] = useState(initialForm);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [success, setSuccess] = useState("");

  // Waiting list state
  const [waitEmail, setWaitEmail] = useState("");
  const [waitBusy, setWaitBusy] = useState(false);
  const [waitMsg, setWaitMsg] = useState("");

  const phoneRequired = config?.phoneRequired ?? true;
  const otpEnabled = (config?.otpEnabled ?? true) && phoneRequired;
  const enabled = config?.enabled ?? false;
  const available = config?.available ?? false;

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm(current => ({ ...current, [key]: value }));
  }

  async function sendCode() {
    setError("");
    setNotice("");
    const phone = normalizePhone(form.phone);
    if (!isValidPhone(phone)) {
      setError("Enter a valid Bangladeshi mobile number, for example 01712345678.");
      return;
    }
    setSendingCode(true);
    try {
      const response = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone, purpose: "PHONE_VERIFICATION" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "We could not send the code. Try again.");
      setForm(current => ({ ...current, phone }));
      setCodeSent(true);
      setNotice(`A 6-digit code is on its way to ${phone}. Enter it below to verify this number.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not send the code. Try again.");
    } finally {
      setSendingCode(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const phone = normalizePhone(form.phone);
      if (phoneRequired && !isValidPhone(phone)) throw new Error("Enter a valid Bangladeshi mobile number, for example 01712345678.");
      if (otpEnabled && !/^\d{6}$/.test(code)) throw new Error("Verify your mobile number with the 6-digit code before you apply.");
      if (form.password.length < 12) throw new Error("Use at least 12 characters for your password.");
      if (form.password !== form.confirmPassword) throw new Error("The two passwords do not match.");
      const body: Record<string, unknown> = {
        contactName: form.contactName,
        email: form.email,
        storeName: form.storeName,
        businessType: form.businessType || "General",
        businessCategorySlug: form.businessCategorySlug || undefined,
        message: form.message || undefined,
        password: form.password,
      };
      if (phoneRequired || form.phone.trim()) { body.phone = phone; }
      if (otpEnabled) body.code = code;
      const response = await fetch("/api/seller-applications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) {
        const message = Array.isArray(result.message) ? result.message.join(" ") : result.message;
        throw new Error(message || "We couldn't submit your application.");
      }
      setSuccess("Application received! ANAN's seller team will review your details. You can sign in with your email or mobile number and the password you chose only after ANAN approves your application. Your store is not active until approval is complete.");
      setForm(initialForm);
      setCode("");
      setCodeSent(false);
      setNotice("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function joinWaitlist(e: FormEvent) {
    e.preventDefault();
    setWaitBusy(true);
    setWaitMsg("");
    try {
      const response = await fetch("/api/seller-onboarding/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: waitEmail }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not join waitlist.");
      setWaitMsg(result.message || "Added to waiting list.");
      setWaitEmail("");
    } catch (cause) {
      setWaitMsg(cause instanceof Error ? cause.message : "Could not join waitlist.");
    } finally {
      setWaitBusy(false);
    }
  }

  if (success) {
    return (
      <div role="status" className="rounded-[4px] border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
        <CheckCircle2 size={28} className="mb-3"/>
        <h2 className="text-lg font-bold">Thank you for applying!</h2>
        <p className="mt-2 text-sm leading-6">{success}</p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <a href="/seller/login" className="text-sm font-bold underline">Go to seller sign in</a>
          <button type="button" onClick={() => setSuccess("")} className="text-sm font-bold underline">Submit another application</button>
        </div>
      </div>
    );
  }

  // Closed state
  if (!enabled || !available) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
          <h2 className="text-lg font-bold">Temporarily closed</h2>
          <p className="mt-2 text-sm leading-6">{config?.message ?? "Seller applications are currently closed."}</p>
        </div>
        {config?.waitingListEnabled && (
          <form onSubmit={joinWaitlist} className="rounded-xl border border-[#e8e2f0] bg-white p-5">
            <h3 className="text-sm font-bold text-[#443456]">Join the waiting list</h3>
            <p className="mt-1 text-xs text-[#8d829c]">We will notify you when applications reopen. Joining is not approval.</p>
            <input
              type="email" required value={waitEmail} onChange={e => setWaitEmail(e.target.value)}
              placeholder="you@example.com" className={fieldClass}
            />
            <button type="submit" disabled={waitBusy} className="mt-3 inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-bold text-white disabled:opacity-50">
              {waitBusy && <LoaderCircle size={14} className="animate-spin"/>} Join waiting list
            </button>
            {waitMsg && <p className="mt-2 text-sm text-[#443456]">{waitMsg}</p>}
          </form>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[#443456]">Contact person
          <input required minLength={2} maxLength={100} autoComplete="name" value={form.contactName} onChange={e => update("contactName", e.target.value)} className={fieldClass} placeholder="Your full name"/>
        </label>
        <label className="block text-sm font-semibold text-[#443456]">Store name
          <input required minLength={2} maxLength={120} value={form.storeName} onChange={e => update("storeName", e.target.value)} className={fieldClass} placeholder="Your shop or brand name"/>
        </label>
        <label className="block text-sm font-semibold text-[#443456]">Email address
          <input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={e => update("email", e.target.value)} className={fieldClass} placeholder="you@example.com"/>
        </label>
        <label className="block text-sm font-semibold text-[#443456]">Password
          <input required type="password" minLength={12} maxLength={200} autoComplete="new-password" value={form.password} onChange={e => update("password", e.target.value)} className={fieldClass} placeholder="At least 12 characters"/>
        </label>
        <label className="block text-sm font-semibold text-[#443456]">Confirm password
          <input required type="password" minLength={12} maxLength={200} autoComplete="new-password" value={form.confirmPassword} onChange={e => update("confirmPassword", e.target.value)} className={fieldClass} placeholder="Type the same password again"/>
        </label>
        <p className="sm:col-span-2 -mt-2 text-[11px] leading-5 text-[#8d829c]">
          Use at least 12 characters with upper-case and lower-case letters, a number and a symbol. You will use this password to sign in after ANAN approves your application; sign-in stays blocked until approval.
        </p>
        {phoneRequired && (
          <label className="block text-sm font-semibold text-[#443456]">Bangladesh mobile number
            <input required type="tel" autoComplete="tel" value={form.phone} onChange={e => { update("phone", e.target.value); setCodeSent(false); setCode(""); }} className={fieldClass} placeholder="01712345678"/>
          </label>
        )}
        {phoneRequired && otpEnabled && (
          <div className="sm:col-span-2 rounded-xl border border-[#e8e2f0] bg-[#faf8fd] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="inline-flex items-center gap-2 text-xs font-bold text-[#443456]"><ShieldCheck size={15} className="text-brand-600"/> Verify your mobile number</p>
              <button
                type="button"
                onClick={sendCode}
                disabled={sendingCode || isValidPhone(normalizePhone(form.phone)) === false}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-brand-200 bg-white px-3 text-xs font-bold text-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sendingCode && <LoaderCircle size={14} className="animate-spin"/>}
                {codeSent ? "Send a new code" : "Send code"}
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-[#8d829c]">We send a 6-digit code by SMS. You cannot apply until this number is verified.</p>
            <label className="mt-3 block text-sm font-semibold text-[#443456]">6-digit code
              <input
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className={`${fieldClass} text-center text-[18px] font-bold tracking-[.4em]`}
                placeholder="000000"
              />
            </label>
          </div>
        )}
        {phoneRequired && !otpEnabled && (
          <p className="sm:col-span-2 text-[11px] leading-5 text-[#8d829c]">Your mobile number will be collected but not SMS-verified.</p>
        )}
        <label className="block text-sm font-semibold text-[#443456] sm:col-span-2">What do you plan to sell?
          <select value={form.businessCategorySlug} onChange={e => {
            const selected = categories.find(c => c.slug === e.target.value);
            update("businessCategorySlug", e.target.value);
            update("businessType", selected?.nameEn ?? e.target.value);
          }} className={fieldClass}>
            <option value="">Choose a business category</option>
            {categories.map(c => (
              <option key={c.id} value={c.slug}>{c.level && c.level > 1 ? `${"  ".repeat(c.level - 1)}${c.nameEn}` : c.nameEn}</option>
            ))}
            {categories.length === 0 && (
              <option value="" disabled>Categories are loading…</option>
            )}
          </select>
        </label>
        <label className="block text-sm font-semibold text-[#443456] sm:col-span-2">Tell us about your business <span className="font-normal text-[#9b91a8]">(optional)</span>
          <textarea rows={4} maxLength={1000} value={form.message} onChange={e => update("message", e.target.value)} className="mt-2 w-full rounded-xl border border-[#e8e2f0] bg-white px-4 py-3 text-sm outline-none transition placeholder:text-[#aaa1b5] focus:border-brand-400 focus:ring-4 focus:ring-brand-100" placeholder="Products, experience, service areas..."/>
        </label>
      </div>
      {notice && <p role="status" className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">{notice}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <p className="text-xs leading-5 text-[#8d829c]">Submitting this form is an application only. ANAN will contact you for identity and business verification. You cannot list products or receive orders until your seller account is verified and approved.</p>
      <button type="submit" disabled={busy} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-bold text-white shadow-[0_9px_22px_rgba(116,52,223,.2)] transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
        {busy && <LoaderCircle size={17} className="animate-spin"/>}
        {busy ? "Submitting..." : "Submit seller application"}
      </button>
    </form>
  );
}
