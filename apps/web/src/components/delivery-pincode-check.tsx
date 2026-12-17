"use client";

import { CheckCircle2, LoaderCircle, MapPin, Truck } from "lucide-react";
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
    <div className="mt-5 rounded-[4px] border border-[#EAEAEC] p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">
        <MapPin size={13} className="text-[#C21847]" aria-hidden /> Delivery options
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
            className="w-full bg-transparent text-[13px] text-[#282C3F] outline-none placeholder:text-[#5F636E]"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="flex h-10 shrink-0 items-center gap-1.5 px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:bg-[#FFF0F4] disabled:opacity-60"
        >
          {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null}
          Check
        </button>
      </form>

      {error ? (
        <p role="alert" className="mt-2 text-[11px] leading-5 text-[#FF5722]">
          {error}
        </p>
      ) : result ? (
        <div role="status" className="mt-2.5 space-y-1.5 text-[11px] leading-5">
          {result.found && result.place ? (
            <>
              <p className="flex items-start gap-1.5 text-[#03A685]">
                <CheckCircle2 size={13} className="mt-0.5 shrink-0" aria-hidden />
                <span>
                  Delivery is available to <strong>{result.postcode}</strong>
                  {placeLine ? <> — {placeLine}</> : null}.
                </span>
              </p>
              <div className="space-y-1 rounded-[4px] bg-[#F8F8FA] px-2.5 py-2">
                {result.place.postOffice ? <Row label="Post office" value={result.place.postOffice} /> : null}
                {result.place.thana ?? result.place.area ? (
                  <Row label="Thana / area" value={(result.place.thana ?? result.place.area) as string} />
                ) : null}
                {result.place.upazila ? <Row label="Upazila" value={result.place.upazila} /> : null}
                {result.place.city ? <Row label="City corporation" value={result.place.city} /> : null}
                {result.place.district ? <Row label="District" value={result.place.district} /> : null}
                {result.place.division ? <Row label="Division" value={result.place.division} /> : null}
                {deliverySubsidy && deliveryBefore ? (
                  <>
                    <Row label="Delivery charge" value={deliveryBefore} />
                    <Row label="Delivery offer" value={`−${deliverySubsidy}`} />
                    <Row label="Delivery fee" value={deliveryFee ?? "—"} />
                  </>
                ) : deliveryFee ? (
                  <Row label="Delivery charge" value={deliveryFee} />
                ) : null}
                {weightCharge ? <Row label="Includes weight charge" value={weightCharge} /> : null}
                {deliveryDays ? <Row label="Delivery in" value={deliveryDays} /> : null}
                {result.cashOnDelivery ? <Row label="Payment" value="Cash on delivery" /> : null}
                {activeCourierLabels ? (
                  <Row label="Courier" value={activeCourierLabels} />
                ) : (
                  <p className="flex items-start gap-1.5 pt-0.5 text-[#5F636E]">
                    <Truck size={12} className="mt-0.5 shrink-0" aria-hidden />
                    <span>{productName} ships after the seller confirms your order; the courier name and date are shared on tracking.</span>
                  </p>
                )}
                {result.freeAboveSubtotalPaisa ? (
                  <p className="pt-0.5 text-[#5F636E]">
                    Free delivery on orders of {formatTaka(result.freeAboveSubtotalPaisa)} or more to this division.
                  </p>
                ) : null}
                <p className="pt-0.5 text-[10px] leading-4 text-[#5F636E]">
                  Estimate for one item. The final charge is calculated at checkout with your full cart, weight, offers or coupon.
                </p>
              </div>
            </>
          ) : (
            <p className="flex items-start gap-1.5 text-[#FF5722]">
              <span>
                We could not find postcode <strong>{result.postcode}</strong> in our Bangladesh post office list. Check the
                number, or pick your full address at checkout. Delivery is available across all {result.districts} districts.
              </span>
            </p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-5 text-[#5F636E]">
          Enter a postcode to see the delivery charge and time for your area.
        </p>
      )}
    </div>
  );
}
