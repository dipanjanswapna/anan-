/**
 * Delivery summary arithmetic for the cart and checkout screens.
 *
 * The server sends `grossFeePaisa` (fee before offers: zone fee + weight
 * charge), `shippingDiscountPaisa` (free-delivery offer) and `totalPaisa`
 * (the payable delivery fee). Older payloads may omit `grossFeePaisa`, so the
 * fallbacks rebuild it from the seller rows or `total + discount`.
 */
export type DeliverySummaryInput = {
  totalPaisa?: string | null;
  grossFeePaisa?: string | null;
  shippingDiscountPaisa?: string | null;
  sellers?: Array<{
    deliveryFeePaisa: string;
    grossFeePaisa?: string | null;
    shippingDiscountPaisa?: string | null;
  }>;
};

/** Whole-paisa string to bigint; anything else counts as 0. */
export function paisaValue(value: string | null | undefined): bigint {
  if (typeof value !== "string" || !/^\d{1,18}$/.test(value.trim())) return 0n;
  return BigInt(value.trim());
}

/** Delivery charge before free-delivery offers, in paisa. */
export function deliveryGrossPaisa(delivery: DeliverySummaryInput): bigint {
  if (delivery.grossFeePaisa !== null && delivery.grossFeePaisa !== undefined) {
    return paisaValue(delivery.grossFeePaisa);
  }
  if (delivery.sellers && delivery.sellers.length > 0) {
    return delivery.sellers.reduce((sum, seller) => {
      if (seller.grossFeePaisa !== null && seller.grossFeePaisa !== undefined) {
        return sum + paisaValue(seller.grossFeePaisa);
      }
      return sum + paisaValue(seller.deliveryFeePaisa) + paisaValue(seller.shippingDiscountPaisa);
    }, 0n);
  }
  return paisaValue(delivery.totalPaisa) + paisaValue(delivery.shippingDiscountPaisa);
}

/** Payable delivery fee labels: pay, free, or a reduced fee after an offer. */
export function sellerDeliveryLabel(seller: {
  deliveryFeePaisa: string;
  grossFeePaisa?: string | null;
  shippingDiscountPaisa?: string | null;
}): string {
  const gross = deliveryGrossPaisa({
    totalPaisa: seller.deliveryFeePaisa,
    grossFeePaisa: seller.grossFeePaisa,
    shippingDiscountPaisa: seller.shippingDiscountPaisa,
  });
  if (gross > 0n && seller.deliveryFeePaisa === "0") return "Free delivery";
  return seller.deliveryFeePaisa;
}

export type SellerDeliveryDetail = {
  zone?: string | null;
  baseFeePaisa?: string | null;
  weightFeePaisa?: string | null;
  codFeePaisa?: string | null;
  billableWeightGrams?: number | null;
  freeRemainingPaisa?: string | null;
  reason?: string | null;
};

/** Plain-language per-seller breakdown parts (zone, base, weight, COD). */
export function sellerDeliveryDetailParts(seller: SellerDeliveryDetail): string[] {
  const parts: string[] = [];
  if (seller.zone === "INSIDE_DHAKA") parts.push("Inside Dhaka");
  else if (seller.zone === "OUTSIDE_DHAKA") parts.push("Outside Dhaka");
  if (seller.reason === "SELLER_FREE") parts.push("Seller free delivery");
  else if (seller.reason === "SELLER_FREE_ABOVE") parts.push("Seller free over threshold");
  else if (seller.reason === "SELLER_FLAT") parts.push("Seller's own rate");
  else if (seller.reason === "PLATFORM_FREE_ABOVE" || seller.reason === "ZONE_FREE_ABOVE") parts.push("Free over threshold");
  return parts;
}
