"use client";

import { FormEvent, useState } from "react";
import { CheckCircle2, Eye, EyeOff, LoaderCircle, Send } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "@/components/toast";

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
const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

const field =
  "h-12 w-full rounded-[4px] border border-[var(--color-border-dark)] bg-white px-4 text-[14px] text-[var(--color-text-main)] outline-none transition placeholder:text-[#9CA3AF] focus:border-[var(--color-brand-primary)] focus:ring-4 focus:ring-[var(--color-brand-primary)]/10";
const fieldArea =
  "w-full rounded-[4px] border border-[var(--color-border-dark)] bg-white px-4 py-3 text-[14px] text-[var(--color-text-main)] outline-none transition placeholder:text-[#9CA3AF] focus:border-[var(--color-brand-primary)] focus:ring-4 focus:ring-[var(--color-brand-primary)]/10";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[var(--color-text-sub)]";
const errorText = "mt-1.5 text-[11.5px] font-semibold text-[var(--color-error)]";
const noticeClass = "rounded-[4px] border border-[var(--color-brand-tint)] bg-[var(--color-brand-tint)] px-3.5 py-2.5 text-[11.5px] leading-5 text-[var(--color-text-main)]";
const errorClass = "rounded-[4px] border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-[12px] leading-5 text-[var(--color-error)]";

function passwordChecks(value: string) {
  return [
    { label: "At least 12 characters", ok: value.length >= 12 },
    { label: "Upper and lower case letters", ok: /[a-z]/.test(value) && /[A-Z]/.test(value) },
    { label: "At least one number", ok: /\d/.test(value) },
    { label: "At least one symbol", ok: /[^A-Za-z0-9]/.test(value) },
  ];
}

export function SellerApplicationForm({ config, categories = [] }: Props) {
  const [form, setForm] = useState(initialForm);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [success, setSuccess] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [waitEmail, setWaitEmail] = useState("");
  const [waitBusy, setWaitBusy] = useState(false);
  const [waitMsg, setWaitMsg] = useState("");

  const phoneRequired = config?.phoneRequired ?? true;
  const otpEnabled = (config?.otpEnabled ?? true) && phoneRequired;
  const enabled = config?.enabled ?? false;
  const available = config?.available ?? false;

  const checks = passwordChecks(form.password);
  const strength = checks.filter((c) => c.ok).length;

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (form.contactName.trim().length < 2) errors.contactName = "Enter your full name (at least 2 characters).";
    if (!isValidEmail(form.email.trim())) errors.email = "Enter a valid email address.";
    if (form.storeName.trim().length < 2) errors.storeName = "Enter your shop or brand name.";
    if (phoneRequired) {
      const phone = normalizePhone(form.phone);
      if (!isValidPhone(phone)) errors.phone = "Enter a valid Bangladeshi mobile number, for example 01712345678.";
    }
    if (form.password.length < 12) errors.password = "Use at least 12 characters.";
    else if (checks.some((c) => !c.ok)) errors.password = "Use upper case, lower case, a number and a symbol.";
    if (form.confirmPassword !== form.password) errors.confirmPassword = "Both passwords must match.";
    if (otpEnabled && !/^\d{6}$/.test(code)) errors.code = "Verify your mobile number with the 6-digit code before you apply.";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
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
      setForm((current) => ({ ...current, phone }));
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
    setError("");
    setSuccess("");
    if (!validate()) return;
    setBusy(true);
    try {
      const phone = normalizePhone(form.phone);
      const body: Record<string, unknown> = {
        contactName: form.contactName,
        email: form.email,
        storeName: form.storeName,
        businessType: form.businessType || "General",
        businessCategorySlug: form.businessCategorySlug || undefined,
        message: form.message || undefined,
        password: form.password,
      };
      if (phoneRequired || form.phone.trim()) body.phone = phone;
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
      setSuccess(
        "Application received! ANAN's seller team will review your details. You can sign in with your email or mobile number and the password you chose only after ANAN approves your application. Your store is not active until approval is complete."
      );
      setForm(initialForm);
      setCode("");
      setCodeSent(false);
      setNotice("");
      toast("Application submitted", "success");
      void import("canvas-confetti")
        .then((m) =>
          m.default({
            particleCount: 90,
            spread: 72,
            origin: { y: 0.6 },
            colors: ["#FF3F6C", "#FF905A", "#282C3F"],
          })
        )
        .catch(() => {});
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
      <motion.div
        role="status"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: "easeOut" }}
        className="rounded-[4px] border border-[#CFE9DA] bg-[#F3FBF6] p-6 text-[#1F6B4A]"
      >
        <CheckCircle2 size={28} className="mb-3" aria-hidden />
        <h2 className="text-[18px] font-bold">Thank you for applying!</h2>
        <p className="mt-2 text-[13px] leading-6">{success}</p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <a href="/seller/login" className="text-[13px] font-bold underline">
            Go to seller sign in
          </a>
          <button type="button" onClick={() => setSuccess("")} className="text-[13px] font-bold underline">
            Submit another application
          </button>
        </div>
      </motion.div>
    );
  }

  if (!enabled || !available) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-4">
        <div className="rounded-[4px] border border-amber-200 bg-amber-50 p-5 text-amber-900">
          <h2 className="text-[16px] font-bold">Temporarily closed</h2>
          <p className="mt-2 text-[13px] leading-6">{config?.message ?? "Seller applications are currently closed."}</p>
        </div>
        {config?.waitingListEnabled && (
          <form onSubmit={joinWaitlist} className="rounded-[4px] border border-[var(--color-border)] bg-white p-5">
            <h3 className="text-[13px] font-bold text-[var(--color-text-main)]">Join the waiting list</h3>
            <p className="mt-1 text-[11.5px] text-[var(--color-text-sub)]">We will notify you when applications reopen. Joining is not approval.</p>
            <input
              type="email"
              required
              value={waitEmail}
              onChange={(e) => setWaitEmail(e.target.value)}
              placeholder="you@example.com"
              className={`mt-3 ${field}`}
            />
            <button
              type="submit"
              disabled={waitBusy}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-[4px] bg-[var(--color-brand-primary)] px-4 text-[12px] font-bold uppercase tracking-[.05em] text-white transition hover:bg-[var(--color-brand-hover)] disabled:opacity-50"
            >
              {waitBusy && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
              Join waiting list
            </button>
            {waitMsg && <p className="mt-2 text-[12px] text-[var(--color-text-main)]">{waitMsg}</p>}
          </form>
        )}
      </motion.div>
    );
  }

  return (
    <motion.form
      onSubmit={submit}
      noValidate
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="space-y-5"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Contact person</span>
          <input
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
            value={form.contactName}
            onChange={(e) => update("contactName", e.target.value)}
            className={field}
            placeholder="Your full name"
          />
          {fieldErrors.contactName ? <p className={errorText}>{fieldErrors.contactName}</p> : null}
        </label>

        <label className="block">
          <span className={label}>Store name</span>
          <input
            required
            minLength={2}
            maxLength={120}
            value={form.storeName}
            onChange={(e) => update("storeName", e.target.value)}
            className={field}
            placeholder="Your shop or brand name"
          />
          {fieldErrors.storeName ? <p className={errorText}>{fieldErrors.storeName}</p> : null}
        </label>

        <label className="block">
          <span className={label}>Email address</span>
          <input
            required
            type="email"
            maxLength={254}
            autoComplete="email"
            value={form.email}
            onChange={(e) => update("email", e.target.value)}
            className={field}
            placeholder="you@example.com"
          />
          {fieldErrors.email ? <p className={errorText}>{fieldErrors.email}</p> : null}
        </label>

        <label className="block">
          <span className={label}>Password</span>
          <div className="relative">
            <input
              required
              type={showPassword ? "text" : "password"}
              minLength={12}
              maxLength={200}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => update("password", e.target.value)}
              className={`${field} pr-11`}
              placeholder="At least 12 characters"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-[4px] text-[var(--color-text-sub)] hover:text-[var(--color-text-main)]"
            >
              {showPassword ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
            </button>
          </div>
          {form.password ? (
            <>
              <div className="mt-2 grid grid-cols-4 gap-1" aria-hidden>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`h-1 rounded-full ${i < strength ? (strength === 4 ? "bg-[var(--color-success)]" : strength >= 2 ? "bg-[var(--color-offer)]" : "bg-[var(--color-brand-primary)]") : "bg-[var(--color-border)]"}`}
                  />
                ))}
              </div>
              <ul className="mt-2 grid gap-0.5 text-[10.5px] leading-4 text-[var(--color-text-sub)]">
                {checks.map((c) => (
                  <li key={c.label} className={c.ok ? "text-[var(--color-success)]" : undefined}>
                    {c.ok ? "✓" : "○"} {c.label}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {fieldErrors.password ? <p className={errorText}>{fieldErrors.password}</p> : null}
        </label>

        <label className="block">
          <span className={label}>Confirm password</span>
          <input
            required
            type={showPassword ? "text" : "password"}
            minLength={12}
            maxLength={200}
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={(e) => update("confirmPassword", e.target.value)}
            className={field}
            placeholder="Type the same password again"
          />
          {fieldErrors.confirmPassword ? <p className={errorText}>{fieldErrors.confirmPassword}</p> : null}
        </label>

        {phoneRequired && (
          <label className="block sm:col-span-2">
            <span className={label}>Bangladesh mobile number</span>
            <div className="flex gap-2">
              <input
                required
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => {
                  update("phone", e.target.value);
                  setCodeSent(false);
                  setCode("");
                }}
                className={field}
                placeholder="01712345678"
              />
              {otpEnabled && (
                <button
                  type="button"
                  onClick={sendCode}
                  disabled={sendingCode || !isValidPhone(normalizePhone(form.phone))}
                  className="inline-flex h-12 shrink-0 items-center gap-2 rounded-[4px] border border-[var(--color-border-dark)] px-4 text-[11px] font-bold uppercase tracking-[.05em] text-[var(--color-text-main)] transition hover:border-[var(--color-text-main)] disabled:opacity-50"
                >
                  {sendingCode ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />}
                  {codeSent ? "Resend" : "Send code"}
                </button>
              )}
            </div>
            {fieldErrors.phone ? <p className={errorText}>{fieldErrors.phone}</p> : null}
            {!otpEnabled && (
              <p className="mt-1.5 text-[11px] leading-5 text-[var(--color-text-muted)]">
                Your mobile number will be collected but not SMS-verified.
              </p>
            )}
          </label>
        )}

        {phoneRequired && otpEnabled && codeSent && (
          <label className="block sm:col-span-2">
            <span className={label}>6-digit code</span>
            <input
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className={`${field} text-center text-[18px] font-bold tracking-[.4em]`}
              placeholder="000000"
            />
            {fieldErrors.code ? <p className={errorText}>{fieldErrors.code}</p> : null}
          </label>
        )}

        <label className="block sm:col-span-2">
          <span className={label}>What do you plan to sell?</span>
          <select
            value={form.businessCategorySlug}
            onChange={(e) => {
              const selected = categories.find((c) => c.slug === e.target.value);
              update("businessCategorySlug", e.target.value);
              update("businessType", selected?.nameEn ?? e.target.value);
            }}
            className={field}
          >
            <option value="">Choose a business category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.level && c.level > 1 ? `${"  ".repeat(c.level - 1)}${c.nameEn}` : c.nameEn}
              </option>
            ))}
            {categories.length === 0 && <option value="" disabled>Categories are loading…</option>}
          </select>
        </label>

        <label className="block sm:col-span-2">
          <span className={label}>
            Tell us about your business <span className="font-normal text-[var(--color-text-muted)]">(optional)</span>
          </span>
          <textarea
            rows={4}
            maxLength={1000}
            value={form.message}
            onChange={(e) => update("message", e.target.value)}
            className={fieldArea}
            placeholder="Products, experience, service areas..."
          />
        </label>
      </div>

      <p className="text-[11px] leading-5 text-[var(--color-text-muted)]">
        Use at least 12 characters with upper-case and lower-case letters, a number and a symbol. You will use this password to sign in after ANAN approves your application; sign-in stays blocked until approval.
      </p>

      {notice ? <p role="status" className={noticeClass}>{notice}</p> : null}
      {error ? <p role="alert" className={errorClass}>{error}</p> : null}

      <p className="text-[11.5px] leading-5 text-[var(--color-text-sub)]">
        Submitting this form is an application only. ANAN will contact you for identity and business verification. You cannot list products or receive orders until your seller account is verified and approved.
      </p>

      <motion.button
        type="submit"
        disabled={busy}
        whileTap={{ scale: 0.97 }}
        whileHover={{ scale: 1.02 }}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--color-brand-primary)] px-6 text-[12px] font-bold uppercase tracking-[.06em] text-white shadow-[0_4px_14px_0_rgba(214,28,78,0.35)] transition hover:bg-[var(--color-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
        {busy ? "Submitting..." : "Submit seller application"}
      </motion.button>
    </motion.form>
  );
}