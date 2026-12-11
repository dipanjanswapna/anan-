/**
 * Paperfly delivery charge estimate (paisa).
 *
 * Paperfly does not return the delivery charge on the booking response, so
 * ANAN records an estimate of what Paperfly will bill the merchant. The
 * estimate follows Paperfly's published rate chart:
 * - same district: 70 taka up to 1kg, then 20 taka per extra kg
 * - periphery (same division, other district): 100 taka per extra kg 25
 * - other district/division: 130 taka per extra kg 20
 * - COD: 0% same district, 1% of the cash collected otherwise
 * - exchange / partial: +50% of the delivery charge (return leg)
 */

/** Same-district delivery (pickup and drop-off in one district). */
export const PAPERFLY_SAME_DISTRICT = "PAPERFLY_SAME_DISTRICT" as const;
/** Periphery: same division, different district. */
export const PAPERFLY_PERIPHERY = "PAPERFLY_PERIPHERY" as const;
/** Other district (different division or far district). */
export const PAPERFLY_OTHER_DISTRICT = "PAPERFLY_OTHER_DISTRICT" as const;

export type PaperflyZone = typeof PAPERFLY_SAME_DISTRICT | typeof PAPERFLY_PERIPHERY | typeof PAPERFLY_OTHER_DISTRICT;

const RATES: Record<PaperflyZone, { basePaisa: bigint; extraKgPaisa: bigint; codBps: bigint }> = {
  [PAPERFLY_SAME_DISTRICT]: { basePaisa: 7000n, extraKgPaisa: 2000n, codBps: 0n },
  [PAPERFLY_PERIPHERY]: { basePaisa: 10000n, extraKgPaisa: 2500n, codBps: 100n },
  [PAPERFLY_OTHER_DISTRICT]: { basePaisa: 13000n, extraKgPaisa: 2000n, codBps: 100n },
};

/**
 * Decide the zone from pickup and recipient geography.
 * - same district (case-insensitive) -> same-district rate
 * - same division, different district -> periphery rate
 * - otherwise (different division, or unknown) -> other-district rate
 *
 * Unknown geography defaults to the other-district rate: it is the safe
 * (higher) estimate, and a seller anywhere in Bangladesh is covered.
 */
export function paperflyZone(input: {
  pickupDistrict?: string | null;
  pickupDivision?: string | null;
  recipientDistrict?: string | null;
  recipientDivision?: string | null;
}): PaperflyZone {
  const norm = (v?: string | null) => (v ?? "").trim().toLowerCase();
  const pd = norm(input.pickupDistrict);
  const rd = norm(input.recipientDistrict);
  const pv = norm(input.pickupDivision);
  const rv = norm(input.recipientDivision);
  if (pd && rd && pd === rd) return PAPERFLY_SAME_DISTRICT;
  if (pv && rv && pv === rv) return PAPERFLY_PERIPHERY;
  return PAPERFLY_OTHER_DISTRICT;
}

/**
 * Estimated Paperfly charge in paisa for one parcel.
 * Weight: first kg included in the base, each extra kg (rounded up) adds.
 * COD: 1% of the collected amount for non-local zones.
 * Exchange: +50% return-leg surcharge on the delivery part.
 */
export function estimatePaperflyChargePaisa(input: {
  zone: PaperflyZone;
  weightGrams?: number | null;
  codAmountPaisa?: bigint | null;
  exchange?: boolean;
}): bigint {
  const rate = RATES[input.zone];
  const grams = input.weightGrams && input.weightGrams > 0 ? Math.ceil(input.weightGrams) : 1000;
  const extraKg = Math.max(0, Math.ceil(grams / 1000) - 1);
  let delivery = rate.basePaisa + rate.extraKgPaisa * BigInt(extraKg);
  if (input.exchange) delivery = delivery + delivery / 2n;
  const cod = rate.codBps > 0n && input.codAmountPaisa && input.codAmountPaisa > 0n
    ? (input.codAmountPaisa * rate.codBps) / 10000n
    : 0n;
  return delivery + cod;
}
