"use client";

import { CheckCircle2, MapPin } from "lucide-react";
import { useState, type FormEvent } from "react";

/**
 * Delivery postcode checker for the product page.
 *
 * ANAN delivers cash-on-delivery to all 64 districts, but the exact delivery
 * date depends on the seller's courier, so this checks the postcode format and
 * states availability — it never invents a delivery date.
 */
export function DeliveryPincodeCheck({ productName }: { productName: string }) {
  const [postcode, setPostcode] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = postcode.trim();
    if (!/^\d{4}$/.test(value)) {
      setResult({ ok: false, message: "Enter a 4-digit Bangladeshi postcode." });
      return;
    }
    setResult({
      ok: true,
      message: `Delivery is available to ${value} — cash on delivery across all 64 districts. ${productName} ships after the seller confirms your order; the courier date is shared on tracking.`,
    });
  };

  return (
    <div className="mt-5 rounded-[4px] border border-[#EAEAEC] p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">
        <MapPin size={13} className="text-[#FF3F6C]" aria-hidden /> Delivery options
      </p>
      <form onSubmit={onSubmit} className="mt-2.5 flex items-center gap-2">
        <label className="flex h-10 flex-1 items-center gap-2 rounded-[4px] border border-[#D4D5D9] px-2.5 focus-within:border-[#FF3F6C]">
          <span className="sr-only">Postcode</span>
          <input
            value={postcode}
            onChange={(event) => setPostcode(event.target.value)}
            inputMode="numeric"
            maxLength={4}
            placeholder="Enter postcode"
            className="w-full bg-transparent text-[13px] text-[#282C3F] outline-none placeholder:text-[#94969F]"
          />
        </label>
        <button
          type="submit"
          className="h-10 shrink-0 px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] transition hover:bg-[#FFF0F4]"
        >
          Check
        </button>
      </form>
      {result ? (
        <p
          role="status"
          className={`mt-2 flex items-start gap-1.5 text-[11px] leading-5 ${result.ok ? "text-[#03A685]" : "text-[#FF5722]"}`}
        >
          {result.ok ? <CheckCircle2 size={13} className="mt-0.5 shrink-0" aria-hidden /> : null}
          <span>{result.message}</span>
        </p>
      ) : (
        <p className="mt-2 text-[11px] leading-5 text-[#94969F]">
          Cash on delivery is available across all 64 districts.
        </p>
      )}
    </div>
  );
}
