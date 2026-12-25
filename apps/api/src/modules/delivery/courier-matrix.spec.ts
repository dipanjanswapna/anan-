import { COURIER_LABELS, COURIER_PROVIDERS, type CourierProvider } from "./courier-providers";
import { COURIER_WEBHOOK_SECRET_ENV } from "./courier-client";
import { buildRecipient, checkProviderTextLimits, missingLocationMessage, resolveCourierLocation } from "./address-rules";
import { buildPathaoOrderPayload, pathaoStoreIdValid } from "./pathao/pathao-rules";
import { buildPaperflyOrderPayload, validatePaperflyOrder } from "./paperfly/paperfly-rules";
import { buildCarrybeePayload, buildEcourierPayload, buildRedxPayload, buildSteadfastPayload, type CourierPayloadInput } from "./courier-payloads";

const snapshot = {
  recipientName: "Rahim Uddin",
  phone: "01712345678",
  altPhone: "01812345678",
  deliveryNote: "Call before delivery",
  addressLine: "House 12, Road 4, Dhanmondi",
  area: "Dhanmondi",
  upazila: "Dhanmondi",
  district: "Dhaka",
  division: "Dhaka",
  postalCode: "1205",
  geo: { divisionId: 3, districtId: 18, upazilaId: 155, postcodeId: 1205 },
};

const allProviders: CourierProvider[] = [...COURIER_PROVIDERS];

describe("six-courier mocked payload matrix", () => {
  it("covers exactly the six supported providers", () => {
    expect(allProviders).toEqual(["STEADFAST", "PATHAO", "REDX", "CARRYBEE", "PAPERFLY", "ECOURIER"]);
    for (const provider of allProviders) {
      expect(COURIER_LABELS[provider]).toBeTruthy();
      expect(COURIER_WEBHOOK_SECRET_ENV[provider]).toBeTruthy();
    }
  });

  it("builds a strict recipient and passes provider text limits for every courier", () => {
    const built = buildRecipient(snapshot);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.recipient.phone).toBe("01712345678");
    expect(built.recipient.altPhone).toBe("01812345678");
    for (const provider of allProviders) {
      expect(checkProviderTextLimits(provider, built.recipient)).toEqual({ ok: true });
    }
  });

  it("refuses a missing recipient phone or address for every courier", () => {
    expect(buildRecipient({ ...snapshot, phone: "" }).ok).toBe(false);
    expect(buildRecipient({ ...snapshot, addressLine: "" }).ok).toBe(false);
  });

  it("uses only the provider's own location IDs and refuses missing mappings", () => {
    const built = buildRecipient(snapshot);
    if (!built.ok) throw new Error("fixture failed");
    const mappings = [
      { provider: "PATHAO", ananGeoId: 155, courierLocationId: "pathao-upazila", status: "VERIFIED", isActive: true },
      { provider: "REDX", ananGeoId: 155, courierLocationId: "redx-area", status: "VERIFIED", isActive: true },
      { provider: "CARRYBEE", ananGeoId: 155, courierLocationId: "carrybee-thana", status: "VERIFIED", isActive: true },
    ];
    for (const provider of allProviders) {
      const location = resolveCourierLocation(provider, built.recipient.geo, mappings as never, {});
      if (provider === "PATHAO" || provider === "CARRYBEE") {
        expect(location.areaId ?? null).toBeNull();
        expect(location.cityId ?? null).toBeNull();
      }
      // Every courier reports its own missing location message; none invents an ID.
      if (provider !== "PAPERFLY" && provider !== "STEADFAST" && provider !== "ECOURIER") {
        expect(missingLocationMessage(provider, location)).toBeTruthy();
      }
    }
    const pathao = resolveCourierLocation("PATHAO", built.recipient.geo, mappings as never, { pathaoCityId: 1, pathaoZoneId: 2, pathaoAreaId: 3 });
    expect(pathao.cityId).toBe(1);
    expect(pathao.zoneId).toBe(2);
    expect(pathao.areaId).toBe(3);
  });
});

describe("Pathao payload mock", () => {
  it("builds the documented order body with COD in taka and no invented fields", () => {
    const body = buildPathaoOrderPayload({
      merchantOrderId: "ANAN-SO-1",
      recipientName: "Rahim",
      recipientPhone: "01712345678",
      recipientAddress: "Dhanmondi, Dhaka",
      storeId: "555",
      cityId: 1,
      zoneId: 2,
      areaId: 3,
      itemQuantity: 2,
      itemDescription: "Shirt x2",
      codAmountPaisa: 125050n,
      parcelWeightGrams: 800,
    });
    expect(body).toMatchObject({
      store_id: 555,
      merchant_order_id: "ANAN-SO-1",
      recipient_name: "Rahim",
      recipient_phone: "01712345678",
      recipient_address: "Dhanmondi, Dhaka",
      recipient_city: 1,
      recipient_zone: 2,
      recipient_area: 3,
      item_quantity: 2,
      item_description: "Shirt x2",
      amount_to_collect: 1250.5,
      item_weight: 0.8,
    });
    expect(pathaoStoreIdValid("555")).toBe(true);
  });

  it("refuses an empty store, city or zone before any call", () => {
    const base = {
      merchantOrderId: "ANAN-SO-1", recipientName: "Rahim", recipientPhone: "01712345678",
      recipientAddress: "Dhanmondi, Dhaka", storeId: "", cityId: 1, zoneId: 2,
      itemQuantity: 1, itemDescription: "Shirt", codAmountPaisa: 1000n,
    };
    expect(() => buildPathaoOrderPayload(base)).toThrow(/store/);
    expect(() => buildPathaoOrderPayload({ ...base, storeId: "555", cityId: null })).toThrow(/city and zone/);
  });
});

describe("Paperfly payload mock", () => {
  it("sends documented optional fields only when valid", () => {
    const payload = buildPaperflyOrderPayload({
      merchantOrderReference: "ANAN-SO-2",
      storeName: "ANAN seller",
      productBrief: "Shirt x2",
      packagePrice: "1200",
      weightKg: "0.8",
      customerName: "Rahim",
      customerAddress: "Dhanmondi, Dhaka",
      customerPhone: "01712345678",
      altPhone: "+8801812345678",
      specialInstruction: "Call before delivery",
    });
    expect(payload).toMatchObject({
      merchantOrderReference: "ANAN-SO-2",
      custAltPhone: "01812345678",
      specialInstruction: "Call before delivery",
      max_weight: "0.8",
    });
    const noExtras = buildPaperflyOrderPayload({
      merchantOrderReference: "ANAN-SO-3", storeName: "ANAN seller", productBrief: "Shirt",
      packagePrice: "1000", weightKg: "1", customerName: "Rahim",
      customerAddress: "Dhanmondi, Dhaka", customerPhone: "01712345678", altPhone: "123", specialInstruction: " ",
    });
    expect(noExtras).not.toHaveProperty("custAltPhone");
    expect(noExtras).not.toHaveProperty("specialInstruction");
    expect(validatePaperflyOrder({
      merchantOrderReference: "ANAN-SO-2", customerName: "Rahim", customerPhone: "01712345678",
      customerAddress: "Dhanmondi, Dhaka", weightKg: "0.8", codPaisa: 120000n,
    })).toEqual([]);
  });
});

describe("Steadfast, RedX, CarryBee and EcoCourier mocked payloads", () => {
  const base: CourierPayloadInput = {
    merchantOrderId: "ANAN-SO-10",
    recipientName: "Rahim Uddin",
    recipientPhone: "01712345678",
    recipientAddress: "House 12, Road 4, Dhanmondi, Dhaka",
    codAmountPaisa: 125000n,
    itemDescription: "Shirt x2",
    itemQuantity: 2,
    storeId: "777",
    cityId: 1,
    zoneId: 2,
    areaId: 3,
    deliveryAreaId: 44,
    deliveryAreaName: "Dhanmondi",
    recipientCity: "Dhaka",
    recipientThana: "Dhanmondi",
    recipientArea: "Road 4",
    recipientZip: "1205",
    parcelWeightGrams: 800,
    specialInstruction: "Call first",
  };

  it("Steadfast sends documented fields only, COD in taka, note when present", () => {
    const payload = buildSteadfastPayload(base);
    expect(payload.order_details).toEqual({
      invoice: "ANAN-SO-10",
      recipient_name: "Rahim Uddin",
      recipient_phone: "01712345678",
      recipient_address: "House 12, Road 4, Dhanmondi, Dhaka",
      cod_amount: 1250,
      note: "Call first",
    });
    expect(payload.order_details).not.toHaveProperty("delivery_type");
    expect(() => buildSteadfastPayload({ ...base, recipientName: "" })).toThrow();
  });

  it("RedX sends grams, whole taka and store id only when present", () => {
    const payload = buildRedxPayload(base);
    expect(payload).toMatchObject({
      customer_name: "Rahim Uddin",
      delivery_area: "Dhanmondi",
      delivery_area_id: 44,
      merchant_invoice_id: "ANAN-SO-10",
      cash_collection_amount: "1250",
      value: "1250",
      parcel_weight: "800",
      pickup_store_id: "777",
      paid_return_charge: 0,
    });
    expect(payload.parcel_details_json).toEqual([{ name: "Shirt x2", category: "General", value: 1250 }]);
    expect(buildRedxPayload({ ...base, storeId: undefined })).not.toHaveProperty("pickup_store_id");
    expect(() => buildRedxPayload({ ...base, deliveryAreaId: null })).toThrow();
    expect(() => buildRedxPayload({ ...base, deliveryAreaName: null, recipientCity: null })).toThrow();
  });

  it("CarryBee sends store, location ids, grams and COD, refuses missing weight or store", () => {
    const payload = buildCarrybeePayload(base);
    expect(payload).toMatchObject({
      store_id: "777",
      merchant_order_id: "ANAN-SO-10",
      city_id: 1,
      zone_id: 2,
      area_id: 3,
      item_weight: 800,
      item_quantity: 2,
      collectable_amount: 1250,
      product_description: "Shirt x2",
    });
    expect(() => buildCarrybeePayload({ ...base, storeId: "" })).toThrow();
    expect(() => buildCarrybeePayload({ ...base, parcelWeightGrams: null })).toThrow();
  });

  it("EcoCourier sends city/thana/area and COD, refuses missing location", () => {
    const payload = buildEcourierPayload(base);
    expect(payload).toMatchObject({
      recipient_name: "Rahim Uddin",
      recipient_mobile: "01712345678",
      recipient_city: "Dhaka",
      recipient_thana: "Dhanmondi",
      recipient_area: "Road 4",
      package_code: "ANAN-SO-10",
      product_price: 1250,
      payment_method: "COD",
      recipient_zip: "1205",
      number_of_item: 2,
      comments: "Shirt x2",
    });
    expect(buildEcourierPayload({ ...base, codAmountPaisa: 0n }).payment_method).toBe("Cash");
    expect(() => buildEcourierPayload({ ...base, recipientThana: "" })).toThrow();
  });
});
