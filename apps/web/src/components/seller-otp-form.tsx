"use client";

import { FormEvent, useState } from "react";
import { LoaderCircle } from "lucide-react";

type Step = "phone" | "code";

const normalizePhone = (value: string) => {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("+880")) return digits;
  if (digits.startsWith("880")) return `+${digits}`;
  if (digits.startsWith("01")) return `+88${digits}`;
  if (digits.startsWith("1")) return `+880${digits}`;
  return digits;
};
const isValidPhone = (value: string) => /^\+8801[3-9]\d{8}$/.test(value);

const fieldClass =
  "mt-2 h-12 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#94969F] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const labelClass = "block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";

export function SellerOtpForm() {
  const [phone, setPhone] = useState("+880");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>("phone");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setNotice("");
    const normalized = normalizePhone(phone);
    if (!isValidPhone(normalized)) {
      setError("Enter a valid Bangladeshi mobile number, for example 01712345678.");
      return;
    }
    setBusy(true);
    try {
      const action = step === "phone" ? "request" : "verify";
      const response = await fetch(`/api/auth/otp/${action}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(step === "phone"
          ? { phone: normalized, purpose: "SELLER_PHONE_VERIFICATION" }
          : { phone: normalized, code, purpose: "SELLER_PHONE_VERIFICATION" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to continue.");
      if (step === "phone") {
        setPhone(normalized);
        setStep("code");
        setNotice("If this number belongs to an approved seller account, a code has been sent.");
      } else {
        window.location.assign("/seller/dashboard");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to continue. Please try again.");
    } finally { setBusy(false); }
  }

  return <div>
    <form onSubmit={submit} className="space-y-4">
      {step === "phone" ? <label className={labelClass}>Seller mobile number
        <input required type="tel" autoComplete="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" className={fieldClass}/>
      </label> : <>
        <p className="text-[11.5px] leading-5 text-[#535766]">Enter the 6-digit code sent to <strong className="font-bold text-[#282C3F]">{phone}</strong>.</p>
        <label className={labelClass}>Verification code
          <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000" className={`${fieldClass} text-center text-[18px] font-bold tracking-[.4em]`}/>
        </label>
      </>}
      {error && <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3 py-2 text-[11.5px] leading-5 text-[#FF5722]">{error}</p>}
      {notice && <p role="status" className="rounded-[4px] border border-[#FFD9E2] bg-[#FFF0F4] px-3 py-2 text-[11.5px] leading-5 text-[#282C3F]">{notice}</p>}
      <button disabled={busy} className="cta-primary h-12 w-full">
        {busy && <LoaderCircle size={17} className="animate-spin"/>}{busy ? "Please wait…" : step === "phone" ? "Send seller login code" : "Verify and sign in"}
      </button>
      {step === "code" && <button type="button" onClick={()=>{setStep("phone");setCode("");setNotice("");setError("");}} className="w-full text-[11px] font-bold uppercase tracking-[.05em] text-[#FF3F6C]">Change mobile number</button>}
    </form>
    <p className="mt-6 border-t border-[#EAEAEC] pt-4 text-[10.5px] leading-5 text-[#94969F]">Only active, Admin-approved seller accounts can sign in. Seller OTP delivery must be configured by ANAN.</p>
  </div>;
}
