import type { CourierProvider } from "./courier-providers";

/**
 * What the seller was quoted when the parcel was booked. A pure snapshot:
 * stored once on the shipment and never recalculated, so a later rate change
 * cannot rewrite what the seller agreed to.
 */
export type QuoteSnapshotInput = {
  provider: CourierProvider;
  weightGrams: number | null;
  codAmountPaisa: bigint;
  customerDeliveryChargePaisa: bigint;
  pickupDistrict: string | null;
  pickupDivision: string | null;
  recipientDistrict: string | null;
  recipientDivision: string | null;
  location: { cityId?: number | null; zoneId?: number | null; areaId?: number | null; storeId?: string | null };
  capturedAt: Date;
};

export type QuoteSnapshot = {
  version: 1;
  provider: CourierProvider;
  capturedAt: string;
  weightGrams: number | null;
  codAmountPaisa: string;
  customerDeliveryChargePaisa: string;
  pickupDistrict: string | null;
  pickupDivision: string | null;
  recipientDistrict: string | null;
  recipientDivision: string | null;
  providerLocation: { cityId: number | null; zoneId: number | null; areaId: number | null; storeId: string | null };
};

/** BigInt becomes a decimal string so the JSON column stays exact. */
export function buildQuoteSnapshot(input: QuoteSnapshotInput): QuoteSnapshot {
  return {
    version: 1,
    provider: input.provider,
    capturedAt: input.capturedAt.toISOString(),
    weightGrams: input.weightGrams,
    codAmountPaisa: input.codAmountPaisa.toString(),
    customerDeliveryChargePaisa: input.customerDeliveryChargePaisa.toString(),
    pickupDistrict: input.pickupDistrict,
    pickupDivision: input.pickupDivision,
    recipientDistrict: input.recipientDistrict,
    recipientDivision: input.recipientDivision,
    providerLocation: {
      cityId: input.location.cityId ?? null,
      zoneId: input.location.zoneId ?? null,
      areaId: input.location.areaId ?? null,
      storeId: input.location.storeId ?? null,
    },
  };
}
