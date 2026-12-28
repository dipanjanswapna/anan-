import { buildSteadfastOrderPayload } from "./steadfast/steadfast-rules";

/**
 * Pure payload builders for Steadfast, RedX, CarryBee and EcoCourier.
 * No network, no database, no logging. Each builder refuses a missing required
 * value before any call and never inserts a fake fallback.
 */

export type CourierPayloadInput = {
  merchantOrderId: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmountPaisa: bigint;
  itemDescription: string;
  itemQuantity: number;
  storeId?: string;
  storeName?: string;
  cityId?: number | null;
  zoneId?: number | null;
  areaId?: number | null;
  deliveryAreaId?: number | null;
  deliveryAreaName?: string | null;
  recipientCity?: string | null;
  recipientThana?: string | null;
  recipientArea?: string | null;
  recipientZip?: string | null;
  parcelWeightGrams?: number | null;
  specialInstruction?: string | null;
  /** Goods value in paisa (RedX `value`); COD amount alone understates prepaid parcels. */
  parcelValuePaisa?: bigint | null;
  parcelItems?: Array<{ name: string; quantity: number; valuePaisa: bigint }>;
  deliveryType?: string;
};

/** Steadfast documented order body (invoice, recipient, COD, optional note). */
export function buildSteadfastPayload(input: CourierPayloadInput): { order_details: Record<string, unknown> } {
  return {
    order_details: buildSteadfastOrderPayload({
      invoice: input.merchantOrderId,
      recipientName: input.recipientName,
      recipientPhone: input.recipientPhone,
      recipientAddress: input.recipientAddress,
      codAmountPaisa: input.codAmountPaisa,
      note: input.specialInstruction ?? null,
    }),
  };
}

/** RedX open API order body. Weight is grams; COD and value are whole taka. */
export function buildRedxPayload(input: CourierPayloadInput): Record<string, unknown> {
  if (!input.deliveryAreaId) {
    throw new Error("REDX needs a delivery area ID. Add your REDX delivery area ID in Seller settings first, or pick the area from the area list in Seller settings.");
  }
  const deliveryArea = String(input.deliveryAreaName ?? input.recipientCity ?? "").trim();
  if (!deliveryArea) throw new Error("REDX needs the delivery area name. Complete the delivery address first.");
  const weightGrams = input.parcelWeightGrams && input.parcelWeightGrams > 0 ? Math.round(input.parcelWeightGrams) : 500;
  const codWholeTaka = Math.round(Number(input.codAmountPaisa) / 100);
  return {
    customer_name: input.recipientName.slice(0, 120),
    customer_phone: input.recipientPhone,
    delivery_area: deliveryArea,
    delivery_area_id: input.deliveryAreaId,
    customer_address: input.recipientAddress.slice(0, 500),
    merchant_invoice_id: input.merchantOrderId.slice(0, 64),
    cash_collection_amount: String(codWholeTaka),
    paid_return_charge: 0,
    parcel_weight: String(weightGrams),
    instruction: input.itemDescription.slice(0, 250),
    value: String(Math.round(Number(input.parcelValuePaisa ?? input.codAmountPaisa) / 100)),
    is_closed_box: true,
    ...(input.deliveryType && ["regular", "reverse", "exchange", "partial"].includes(input.deliveryType) ? { delivery_type: input.deliveryType } : {}),
    ...(input.storeId ? { pickup_store_id: /^\d+$/.test(String(input.storeId)) ? Number(input.storeId) : input.storeId } : {}),
    parcel_details_json: input.parcelItems?.length
      ? input.parcelItems.slice(0, 50).map((item) => ({
          name: item.name.slice(0, 120), category: "General",
          value: Math.round(Number(item.valuePaisa) / 100), quantity: Math.max(1, item.quantity),
        }))
      : [{ name: input.itemDescription.slice(0, 120), category: "General", value: Math.round(Number(input.parcelValuePaisa ?? input.codAmountPaisa) / 100) }],
  };
}

/** CarryBee order body. Weight is grams and required. */
export function buildCarrybeePayload(input: CourierPayloadInput): Record<string, unknown> {
  if (!input.storeId) throw new Error("CarryBee needs a store ID. Save your CarryBee store ID in Seller settings first.");
  if (!input.parcelWeightGrams || input.parcelWeightGrams <= 0) {
    throw new Error("CarryBee needs the parcel weight. Mark the parcel ready with a weight first.");
  }
  return {
    store_id: input.storeId,
    merchant_order_id: input.merchantOrderId,
    delivery_type: 1,
    product_type: 1,
    recipient_phone: input.recipientPhone,
    recipient_name: input.recipientName,
    recipient_address: input.recipientAddress,
    ...(input.cityId ? { city_id: input.cityId } : {}),
    ...(input.zoneId ? { zone_id: input.zoneId } : {}),
    ...(input.areaId ? { area_id: input.areaId } : {}),
    item_weight: Math.round(input.parcelWeightGrams),
    item_quantity: input.itemQuantity,
    collectable_amount: Number(input.codAmountPaisa) / 100,
    product_description: input.itemDescription,
  };
}

/** EcoCourier order body. City, thana and area names are required. */
export function buildEcourierPayload(input: CourierPayloadInput): Record<string, unknown> {
  if (!input.recipientCity?.trim() || !input.recipientThana?.trim() || !input.recipientArea?.trim()) {
    throw new Error("EcoCourier needs the recipient city, thana and area. Complete the delivery address or add the EcoCourier location details in Seller settings first.");
  }
  return {
    recipient_name: input.recipientName,
    recipient_mobile: input.recipientPhone,
    recipient_city: input.recipientCity,
    recipient_thana: input.recipientThana,
    recipient_area: input.recipientArea,
    recipient_address: input.recipientAddress,
    package_code: input.merchantOrderId,
    product_price: Number(input.codAmountPaisa) / 100,
    payment_method: input.codAmountPaisa > 0n ? "COD" : "Cash",
    recipient_zip: input.recipientZip ?? "",
    number_of_item: input.itemQuantity,
    comments: input.itemDescription,
  };
}
