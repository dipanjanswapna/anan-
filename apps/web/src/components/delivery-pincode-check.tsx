"use client";

import { AlertCircle, CheckCircle2, ChevronDown, Clock, LoaderCircle, MapPin, ShieldCheck, Truck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatTaka } from "@/lib/format";

type Place = {
  postOffice: string;
  thana: string | null;
  area: string | null;
  district: string | null;
  division: string | null;
  upazila: string | null;
  city: string | null;
};

type Courier = {
  provider: string;
  slug: string;
  label: string;
  enabled: boolean;
  ready: boolean;
};

type CheckResult = {
  postcode: string;
  found: boolean;
  place: Place | null;
  feePaisa: string | null;
  feePaisaBase: string | null;
  weightFeePaisa: string | null;
  feeBeforeDiscountPaisa: string | null;
  subsidy: { source: string; amountPaisa: string; funding?: string } | null;
  freeAboveSubtotalPaisa: string | null;
  freeShippingApplied: boolean;
  minDays: number | null;
  maxDays: number | null;
  cashOnDelivery: boolean;
  districts: number;
  couriers: Courier[];
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-[#5F636E]">{label}</span>
      <span className="text-right font-semibold text-[#282C3F]">{value}</span>
    </div>
  );
}

/**
 * Delivery postcode checker for the product page.
 *
 * The buyer types one 4-digit postcode. The page answers with the full
 * place name from the same Bangladesh geo data the address picker uses
 * (post office, thana, upazila, district, division), the delivery charge
 * and the delivery days from the live DeliveryRate table, and which
 * couriers are switched on. The fee is the same fee the checkout charges,
 * and the couriers are the same switchboard the seller and the Admin use,
 * so nothing shown here can disagree with checkout later.
 */
export function DeliveryPincodeCheck({
  productName,
  pricePaisa,
  productId,
  weightGrams,
}: {
  productName: string;
  pricePaisa?: string;
  productId?: string;
  weightGrams?: number | null;
}) {
  const [postcode, setPostcode] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = postcode.trim();
    if (!/^\d{4}$/.test(value)) {
      setResult(null);
      setError("Enter a 4-digit Bangladeshi postcode.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ postcode: value });
      if (pricePaisa) query.set("subtotalPaisa", pricePaisa);
      if (productId) query.set("productId", productId);
      if (weightGrams && weightGrams > 0) query.set("weightGrams", String(Math.round(weightGrams)));
      const response = await fetch(`/api/delivery/postcode?${query.toString()}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as CheckResult & { message?: string };
      if (!response.ok) {
        setResult(null);
        setError(payload.message ?? "The delivery service is temporarily unavailable. Please try again.");
        return;
      }
      setResult(payload);
    } catch {
      setResult(null);
      setError("The delivery service is temporarily unavailable. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const placeLine = result?.place
    ? [result.place.postOffice, result.place.thana ?? result.place.area, result.place.upazila, result.place.district, result.place.division]
        .filter(Boolean)
        .filter((part, index, all) => all.indexOf(part) === index)
        .join(", ")
    : "";

  const deliveryFee =
    result?.feePaisa === null || result?.feePaisa === undefined
      ? null
      : result.feePaisa === "0"
        ? "Free"
        : formatTaka(result.feePaisa);
  const deliveryBefore = result?.feeBeforeDiscountPaisa ? formatTaka(result.feeBeforeDiscountPaisa) : null;
  const deliverySubsidy = result?.subsidy && result.subsidy.amountPaisa !== "0" ? formatTaka(result.subsidy.amountPaisa) : null;
  const weightCharge = result?.weightFeePaisa && result.weightFeePaisa !== "0" ? formatTaka(result.weightFeePaisa) : null;
  const deliveryDays =
    result && result.minDays !== null && result.maxDays !== null
      ? result.minDays === result.maxDays
        ? `${result.minDays} day${result.minDays === 1 ? "" : "s"}`
        : `${result.minDays}–${result.maxDays} days`
      : null;
  const onCouriers = (result?.couriers ?? []).filter((courier) => courier.enabled && courier.ready);
  const activeCourierLabels = onCouriers.map((courier) => courier.label).join(", ");

  return (
    <div className="commerce-panel mt-5 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[#F0EEF2] bg-gradient-to-r from-[#FFF7F9] via-white to-white px-4 py-3">
        <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.09em] text-[#282C3F]">
          <span className="commerce-icon-tile h-7 w-7 rounded-[8px]">
            <MapPin size={13} aria-hidden />
          </span>
          Delivery options
        </p>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D9F0E7] bg-[#F3FBF6] px-2.5 py-1 text-[9.5px] font-bold text-[#0b6b56]">
          <span className="commerce-live-dot" aria-hidden /> Live rates
        </span>
      </div>

      <div className="p-4">
        <form
          onSubmit={onSubmit}
          className="flex items-center gap-2 rounded-[10px] border border-[#E4E4E9] bg-white p-1.5 pl-3 transition focus-within:border-[#FF89A9] focus-within:ring-4 focus-within:ring-[#FFF0F4]"
        >
          <MapPin size={15} className="shrink-0 text-[#C21847]" aria-hidden />
          <label className="min-w-0 flex-1">
            <span className="sr-only">Postcode</span>
            <input
              value={postcode}
              onChange={(event) => setPostcode(event.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              maxLength={4}
              placeholder="Enter postcode"
              autoComplete="postal-code"
              className="h-9 w-full bg-transparent text-[13px] font-semibold tracking-[.02em] text-[#282C3F] outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-[#94969F]"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="commerce-btn-primary h-9 shrink-0 px-4 text-[11px] font-extrabold uppercase tracking-[.05em]"
          >
            {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null}
            Check
          </button>
        </form>
        <p className="mt-2 flex items-center justify-between gap-2 text-[10.5px] leading-4 text-[#5F636E]">
          <span>Enter your 4-digit postcode to see the charge and time for your area.</span>
          <span className="hidden shrink-0 font-semibold text-[#94969F] sm:inline">e.g. 1207</span>
        </p>

        <div aria-live="polite">
          {loading ? (
            <div className="commerce-fade mt-3.5 space-y-2.5">
              <div className="commerce-skeleton h-10 w-full" />
              <div className="grid grid-cols-2 gap-2.5">
                <div className="commerce-skeleton h-20 w-full" />
                <div className="commerce-skeleton h-20 w-full" />
              </div>
              <p className="sr-only" role="status">Checking delivery options</p>
            </div>
          ) : error ? (
            <p
              role="alert"
              className="commerce-rise mt-3.5 flex items-start gap-2 rounded-[9px] border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] font-semibold leading-5 text-rose-700"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
              {error}
            </p>
          ) : result ? (
            <div role="status" className="commerce-rise mt-3.5 space-y-3">
              {result.found && result.place ? (
                <>
                  <p className="flex items-start gap-2 rounded-[9px] border border-[#D9F0E7] bg-[#F3FBF6] px-3 py-2.5 text-[11.5px] leading-5 text-[#0b6b56]">
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden />
                    <span>
                      Delivery is available to <strong>{result.postcode}</strong>
                      {placeLine ? <> — {placeLine}</> : null}.
                    </span>
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="commerce-panel-soft p-3">
                      <p className="text-[9.5px] font-bold uppercase tracking-[.08em] text-[#5F636E]">Delivery charge</p>
                      <p className="commerce-tabular mt-1 text-[20px] font-black leading-7 tracking-tight text-[#282C3F]">
                        {deliveryFee ?? "—"}
                      </p>
                      <p className="mt-0.5 text-[10px] leading-4 text-[#5F636E]">
                        {weightCharge ? `Includes ${weightCharge} weight charge` : deliverySubsidy ? `After ${deliverySubsidy} offer` : "For one item"}
                      </p>
                    </div>
                    <div className="commerce-panel-soft p-3">
                      <p className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[.08em] text-[#5F636E]">
                        <Clock size={10} aria-hidden /> Delivery time
                      </p>
                      <p className="mt-1 text-[20px] font-black leading-7 tracking-tight text-[#282C3F]">{deliveryDays ?? "—"}</p>
                      <p className="mt-0.5 text-[10px] leading-4 text-[#5F636E]">After the seller confirms</p>
                    </div>
                  </div>

                  <details className="commerce-panel-soft group px-3 py-2.5">
                    <summary className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#282C3F]">
                      Post office &amp; area details
                      <ChevronDown size={13} className="text-[#535766] transition group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="mt-2 space-y-1.5 border-t border-[#ECECEF] pt-2 text-[11px] leading-5">
                      {result.place.postOffice ? <Row label="Post office" value={result.place.postOffice} /> : null}
                      {result.place.thana ?? result.place.area ? (
                        <Row label="Thana / area" value={(result.place.thana ?? result.place.area) as string} />
                      ) : null}
                      {result.place.upazila ? <Row label="Upazila" value={result.place.upazila} /> : null}
                      {result.place.city ? <Row label="City corporation" value={result.place.city} /> : null}
                      {result.place.district ? <Row label="District" value={result.place.district} /> : null}
                      {result.place.division ? <Row label="Division" value={result.place.division} /> : null}
                    </div>
                  </details>

                  <div className="commerce-panel-soft space-y-1.5 px-3 py-2.5 text-[11px] leading-5">
                    {deliverySubsidy && deliveryBefore ? (
                      <>
                        <Row label="Charge before offer" value={deliveryBefore} />
                        <Row label="Delivery offer" value={`−${deliverySubsidy}`} />
                      </>
                    ) : null}
                    {weightCharge ? <Row label="Weight charge" value={`Included · ${weightCharge}`} /> : null}
                    {result.cashOnDelivery ? <Row label="Payment" value="Cash on delivery" /> : null}
                    {activeCourierLabels ? (
                      <Row label="Courier" value={activeCourierLabels} />
                    ) : (
                      <p className="flex items-start gap-1.5 border-t border-[#ECECEF] pt-2 text-[#5F636E]">
                        <Truck size={12} className="mt-0.5 shrink-0" aria-hidden />
                        <span>{productName} ships after the seller confirms your order; the courier name and date are shared on tracking.</span>
                      </p>
                    )}
                    {result.freeAboveSubtotalPaisa ? (
                      <p className="flex items-start gap-1.5 border-t border-[#ECECEF] pt-2 text-[#5F636E]">
                        <ShieldCheck size={12} className="mt-0.5 shrink-0 text-[#03A685]" aria-hidden />
                        <span>Free delivery on orders of {formatTaka(result.freeAboveSubtotalPaisa)} or more to this division.</span>
                      </p>
                    ) : null}
                    <p className="border-t border-[#ECECEF] pt-2 text-[10px] leading-4 text-[#5F636E]">
                      Estimate for one item. The final charge is calculated at checkout with your full cart, weight, offers or coupon.
                    </p>
                  </div>
                </>
              ) : (
                <p className="flex items-start gap-2 rounded-[9px] border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-[#8A4B00]">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                  <span>
                    We could not find postcode <strong>{result.postcode}</strong> in our Bangladesh post office list. Check the
                    number, or pick your full address at checkout. Delivery is available across all {result.districts} districts.
                  </span>
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
