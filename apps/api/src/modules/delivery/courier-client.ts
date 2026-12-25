import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import RouteXpress, {
  type CarrybeeWebhookPayload,
  type PathaoWebhookPayload,
  type PaperflyWebhookPayload,
  type RedXWebhookPayload,
  type SteadfastWebhookPayload,
} from "routexpress-bd";
import { COURIER_SLUGS, COURIER_ENV_VARS, readCredentials, takaToPaisa, type CourierProvider } from "./courier-providers";
import { PathaoHttp } from "./pathao/pathao-http";
import { buildPathaoOrderPayload, pathaoBaseUrl, pathaoEventMapping, verifyPathaoWebhook, type PathaoOrderInput } from "./pathao/pathao-rules";
import {
  buildPaperflyOrderPayload,
  paperflyAmbiguousFailure,
  paperflyEventMapping,
  paperflyExchangeEligible,
  validatePaperflyOrder,
  verifyPaperflyWebhook,
} from "./paperfly/paperfly-rules";

/**
 * Thin wrapper over the RouteXpress unified client.
 *
 * RouteXpress is an ES module (`"type": "module"`). Nest compiles this API to
 * CommonJS, so the default import cannot be used directly; the package is loaded
 * with a dynamic `import()` and cached after the first call. One client is built
 * per call out of the env credentials that are actually present, so a courier
 * without keys is simply absent instead of failing at boot.
 *
 * RouteXpress returns an `ErrorResponse` object (`{ status, message }`) instead
 * of throwing on provider failures. Every method here converts that into a real
 * `Error` so callers handle one failure shape.
 */

export type CourierBooking = {
  consignmentId: string;
  trackingNumber: string;
  trackingUrl: string | null;
  codAmountPaisa: bigint | null;
  deliveryChargePaisa: bigint | null;
  providerStatus: string | null;
  raw: unknown;
};

export type CourierStatusUpdate = {
  providerStatus: string;
  mapping: "PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "DELIVERY_FAILED" | "RETURNED" | "LABEL_CREATED" | "UNKNOWN";
  description: string | null;
};

type RouteXpressInstance = InstanceType<typeof RouteXpress>;

@Injectable()
export class CourierClient {
  private readonly logger = new Logger(CourierClient.name);
  private modulePromise: Promise<{ default: typeof RouteXpress }> | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly pathao: PathaoHttp,
  ) {}

  private loadModule() {
    if (!this.modulePromise) {
      this.modulePromise = import("routexpress-bd") as Promise<{ default: typeof RouteXpress }>;
    }
    return this.modulePromise;
  }

  private async buildClient(
    providers: CourierProvider[],
    credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>,
  ): Promise<RouteXpressInstance> {
    const { default: RouteXpressClient } = await this.loadModule();
    const wanted = new Set(providers);
    // A seller's own courier credentials win over the platform env vars.
    // Booking always uses the connected seller's account when one is given;
    // the platform account is only the fallback for legacy shipments.
    const creds = (p: CourierProvider) => credentialOverrides?.[p] ?? readCredentials(p);
    const config: ConstructorParameters<typeof RouteXpress>[0] = {};
    const webhookBase = (this.config.get<string>("ANAN_PUBLIC_API_URL") ?? "").replace(/\/$/, "");

    if (wanted.has("STEADFAST")) {
      const c = creds("STEADFAST");
      config.steadfast = { apiKey: c["STEADFAST_API_KEY"]!, apiSecret: c["STEADFAST_API_SECRET"]! };
    }
    // Pathao is not configured here: it has one client, `PathaoHttp`, used by
    // the token service and by `bookPathao` / `fetchPathaoStatus` below.
    if (wanted.has("REDX")) {
      const c = creds("REDX");
      // A seller's own token decides the environment: a sandbox token must
      // hit sandbox.redx.com.bd, a live token the production host. The
      // seller field REDX_ENVIRONMENT (sandbox|production, stored with the
      // encrypted credentials) wins; the platform env is the fallback.
      const envText = String(c["REDX_ENVIRONMENT"] ?? process.env.REDX_ENVIRONMENT ?? "").trim().toLowerCase();
      const environment = (envText === "sandbox" || envText === "development" ? "development" : "production") as "production" | "development";
      config.redx = {
        apiKey: c["REDX_API_KEY"]!,
        environment,
      };
    }
    if (wanted.has("CARRYBEE")) {
      const c = creds("CARRYBEE");
      config.carrybee = {
        clientId: c["CARRYBEE_CLIENT_ID"]!,
        clientSecret: c["CARRYBEE_CLIENT_SECRET"]!,
        clientContext: c["CARRYBEE_CLIENT_CONTEXT"]!,
        environment: (process.env.CARRYBEE_ENVIRONMENT === "production" ? "production" : "sandbox") as "sandbox" | "production",
      };
    }
    if (wanted.has("PAPERFLY")) {
      const c = creds("PAPERFLY");
      config.paperfly = {
        username: c["PAPERFLY_USERNAME"]!,
        password: c["PAPERFLY_PASSWORD"]!,
        apiKey: c["PAPERFLY_API_KEY"]!,
      };
    }
    if (wanted.has("ECOURIER")) {
      const c = creds("ECOURIER");
      config.ecourier = {
        apiKey: c["ECOURIER_API_KEY"]!,
        apiSecret: c["ECOURIER_API_SECRET"]!,
        userId: c["ECOURIER_USER_ID"]!,
        environment: (process.env.ECOURIER_ENVIRONMENT === "production" ? "production" : "sandbox") as "sandbox" | "production",
      };
    }

    if (webhookBase) {
      config.webhooks = {
        steadfast: {
          enabled: wanted.has("STEADFAST"),
          webhookUrl: `${webhookBase}/api/v1/delivery/webhooks/steadfast`,
          apiSecret: process.env.STEADFAST_WEBHOOK_SECRET ?? "",
        },
        redx: {
          enabled: wanted.has("REDX"),
          webhookUrl: `${webhookBase}/api/v1/delivery/webhooks/redx`,
          apiAccessToken: process.env.REDX_WEBHOOK_ACCESS_TOKEN ?? "",
        },
        carrybee: {
          enabled: wanted.has("CARRYBEE"),
          webhookUrl: `${webhookBase}/api/v1/delivery/webhooks/carrybee`,
          webhookSecret: process.env.CARRYBEE_WEBHOOK_SECRET ?? "",
        },
        paperfly: {
          enabled: wanted.has("PAPERFLY"),
          webhookUrl: `${webhookBase}/api/v1/delivery/webhooks/paperfly`,
          webhookSecret: process.env.PAPERFLY_WEBHOOK_SECRET ?? "",
        },
      };
    }
    return new RouteXpressClient(config);
  }

  /** Throw the provider's message when RouteXpress returned an error object. */
  private unwrap<T>(result: T, provider: CourierProvider): T {
    if (result && typeof result === "object") {
      const maybe = result as { status?: unknown; message?: unknown; success?: unknown };
      const looksLikeError =
        typeof maybe.status === "number" &&
        maybe.status >= 400 &&
        typeof maybe.message === "string" &&
        !("data" in result) &&
        !("consignment_id" in result) &&
        !("tracking_id" in result);
      if (looksLikeError) {
        throw new Error(`${provider} rejected the request (HTTP ${maybe.status}): ${maybe.message}`);
      }
    }
    return result;
  }

  /**
   * Book one parcel with one courier. `input` is already in ANAN terms (taka as
   * paisa); each provider payload below is the only place that knows the
   * courier's own field names.
   */
  async book(
    provider: CourierProvider,
    input: {
      merchantOrderId: string;
      recipientName: string;
      recipientPhone: string;
      recipientAddress: string;
      codAmountPaisa: bigint;
      itemDescription: string;
      itemQuantity: number;
      storeId: string;
      storeName: string;
      cityId?: number | null;
      zoneId?: number | null;
      areaId?: number | null;
      deliveryAreaId?: number | null;
      deliveryAreaName?: string | null;
      recipientCity?: string | null;
      recipientThana?: string | null;
      recipientArea?: string | null;
      recipientZip?: string | null;
      /** Seller-declared parcel weight in grams. Paperfly books kg, so the
       * PAPERFLY case converts it; null keeps the provider default of 1kg. */
      parcelWeightGrams?: number | null;
      /** Paperfly exchange parcel: the customer hands back an item at the
       * door. Only sent when all three fields are present. */
      exchange?: { description: string; pricePaisa: bigint; weightGrams: number } | null;
      /** Current shipment status for exchange eligibility; absent on a new booking. */
      parcelStatus?: string | null;
      /** Paperfly optional fields (documented `custAltPhone`, `specialInstruction`). */
      recipientAltPhone?: string | null;
      specialInstruction?: string | null;
    },
    credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>,
  ): Promise<CourierBooking> {
    const client = await this.buildClient([provider], credentialOverrides);
    const slug = COURIER_SLUGS[provider];
    const codTaka = Number(input.codAmountPaisa) / 100;

    switch (provider) {
      case "STEADFAST": {
        const orderDetails = {
          invoice: input.merchantOrderId,
          recipient_name: input.recipientName.slice(0, 100),
          recipient_phone: input.recipientPhone,
          recipient_address: input.recipientAddress.slice(0, 250),
          cod_amount: codTaka,
          item_description: input.itemDescription.slice(0, 250),
          total_lot: input.itemQuantity,
          delivery_type: 0,
          // Steadfast truncates long fields itself; the slices above keep
          // our payload inside the documented limits (invoice 100,
          // address 250 in the validator, 490 on the server).
        };
        let result;
        try {
          result = this.unwrap(await client.createOrder("steadfast", { order_details: orderDetails }), provider);
        } catch (error) {
          // Steadfast refuses a second parcel on the same invoice. On a
          // retry after a timeout that refusal usually means the first
          // booking DID land — look the invoice up and reuse that parcel
          // instead of failing (and never double-book).
          const recovered = await this.recoverSteadfastByInvoice(client, input.merchantOrderId).catch(() => null);
          if (recovered) result = recovered;
          else throw error;
        }
        const row = result as { consignment_id?: number | string; tracking_code?: string; cod_amount?: number; status?: string; delivery_status?: string };
        return {
          consignmentId: String(row.consignment_id ?? ""),
          trackingNumber: String(row.tracking_code ?? row.consignment_id ?? ""),
          trackingUrl: row.tracking_code ? `https://portal.packzy.com/track/${row.tracking_code}` : null,
          codAmountPaisa: input.codAmountPaisa,
          deliveryChargePaisa: null,
          providerStatus: row.status ?? row.delivery_status ?? null,
          raw: result,
        };
      }
      case "PATHAO":
        // Pathao booking needs the resolved account's token, which only
        // `bookPathao` has. Never book here with env credentials.
        throw new Error("Pathao booking is handled by bookPathao with the resolved Pathao account.");
      case "REDX": {
        if (!input.deliveryAreaId) throw new Error("REDX needs a delivery area ID. Add your REDX delivery area ID in Seller settings first, or pick the area from the area list in Seller settings.");
        // RedX parcel_weight is in GRAMS (500 = 0.5kg in their examples), so
        // the seller's real parcel weight goes through untouched; the old
        // hardcoded "1" booked every parcel as 1 gram.
        const weightGrams = input.parcelWeightGrams && input.parcelWeightGrams > 0 ? Math.round(input.parcelWeightGrams) : 500;
        // RedX expects whole taka for COD/value: paisa divides exactly here
        // because every order total ends in whole taka, and rounding keeps
        // a fractional paisa from ever leaving the server.
        const codWholeTaka = Math.round(codTaka);
        const result = this.unwrap(
          await client.createOrder("redx", {
            customer_name: input.recipientName.slice(0, 120),
            customer_phone: input.recipientPhone,
            delivery_area: input.deliveryAreaName ?? input.recipientCity ?? "Bangladesh",
            delivery_area_id: input.deliveryAreaId,
            customer_address: input.recipientAddress.slice(0, 500),
            merchant_invoice_id: input.merchantOrderId.slice(0, 64),
            cash_collection_amount: String(codWholeTaka),
            // No paid-return agreement is configured, so 0 (omit-equivalent)
            // keeps RedX from charging the buyer a return fee we never quoted.
            paid_return_charge: 0,
            parcel_weight: String(weightGrams),
            instruction: input.itemDescription.slice(0, 250),
            value: String(codWholeTaka),
            is_closed_box: true,
            ...(input.storeId ? { pickup_store_id: input.storeId } : {}),
            parcel_details_json: [{ name: input.itemDescription.slice(0, 120), category: "General", value: codWholeTaka }],
          } as never),
          provider,
        );
        const row = result as { tracking_id?: string };
        const tracking = String(row.tracking_id ?? "");
        // The parcel exists now on RedX. Ask for its real charge so the
        // money split and courier payable carry the courier's own number
        // instead of a blank. Best effort only: a failed charge lookup
        // must never fail a booking that already landed.
        let redxChargePaisa: bigint | null = null;
        let infoStatus = "";
        if (tracking) {
          try {
            const info = this.unwrap(await client.getParcelInfoByTrackingCode(tracking), provider) as unknown;
            redxChargePaisa = redxParcelChargePaisa(info);
            infoStatus = redxParcelStatus(info);
          } catch { /* charge stays null; quote fallback below */ }
        }
        // Charge fallback: parcel/info charge, then charge_calculator quote
        // from store info. Best effort only; a failed lookup must never fail
        // a booking that already landed.
        if (redxChargePaisa === null && input.deliveryAreaId) {
          redxChargePaisa = await this.redxQuoteFallback(client, {
            deliveryAreaId: input.deliveryAreaId, storeId: input.storeId,
            codAmountPaisa: input.codAmountPaisa, weightGrams,
          });
        }
        return {
          consignmentId: tracking,
          trackingNumber: tracking,
          trackingUrl: tracking ? `https://redx.com.bd/track/${tracking}` : null,
          codAmountPaisa: input.codAmountPaisa,
          deliveryChargePaisa: redxChargePaisa,
          providerStatus: infoStatus || null,
          raw: result,
        };
      }
      case "CARRYBEE": {
        if (!input.storeId) throw new Error("CarryBee needs a store ID. Save your CarryBee store ID in Seller settings first.");
        const result = this.unwrap(
          await client.createOrder("carrybee", {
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
            item_weight: input.parcelWeightGrams && input.parcelWeightGrams > 0 ? Math.round(input.parcelWeightGrams) : (() => { throw new Error("CarryBee needs the parcel weight. Mark the parcel ready with a weight first."); })(),
            item_quantity: input.itemQuantity,
            collectable_amount: codTaka,
            product_description: input.itemDescription,
          } as never),
          provider,
        );
        const row = result as { order?: { consignment_id?: string; delivery_fee?: string | number; cod_fee?: number } };
        const consignment = String(row.order?.consignment_id ?? "");
        return {
          consignmentId: consignment,
          trackingNumber: consignment,
          trackingUrl: consignment ? `https://carrybee.com/track/${consignment}` : null,
          codAmountPaisa: input.codAmountPaisa,
          deliveryChargePaisa: row.order?.delivery_fee != null ? BigInt(Math.round(Number(row.order.delivery_fee) * 100)) : null,
          providerStatus: null,
          raw: result,
        };
      }
      case "PAPERFLY": {
        const weightKg = input.parcelWeightGrams && input.parcelWeightGrams > 0
          ? String(Math.max(0.1, Math.ceil(input.parcelWeightGrams) / 1000))
          : "1";
        const exchange = input.exchange;
        if (exchange && !paperflyExchangeEligible(input.parcelStatus)) {
          throw new Error("Paperfly exchange is allowed only before the parcel is delivered, returned or cancelled.");
        }
        const problems = validatePaperflyOrder({
          merchantOrderReference: input.merchantOrderId,
          customerName: input.recipientName,
          customerPhone: input.recipientPhone,
          customerAddress: input.recipientAddress,
          weightKg,
          codPaisa: input.codAmountPaisa,
        });
        if (problems.length) throw new Error(`Paperfly booking needs: ${problems.join(" ")}`);
        // The library type has no fields for the two documented optional
        // values, but it passes the object through unchanged (validator only
        // checks required fields), so the built payload goes as-is.
        const payload = buildPaperflyOrderPayload({
          merchantOrderReference: input.merchantOrderId,
          storeName: input.storeName || "ANAN seller",
          productBrief: input.itemDescription,
          packagePrice: String(codTaka),
          weightKg,
          customerName: input.recipientName,
          customerAddress: input.recipientAddress,
          customerPhone: input.recipientPhone,
          altPhone: input.recipientAltPhone,
          specialInstruction: input.specialInstruction,
          exchange: exchange
            ? {
                description: exchange.description,
                priceTaka: String(Number(exchange.pricePaisa) / 100),
                weightKg: exchange.weightGrams > 0 ? String(Math.max(0.1, Math.ceil(exchange.weightGrams) / 1000)) : weightKg,
              }
            : null,
        });
        let result: unknown;
        try {
          result = this.unwrap(await client.createPaperflyOrder(payload as never), provider);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          // A timeout or network failure is ambiguous: the parcel may exist.
          // Look it up by reference before reporting a failure; never book again.
          const recovered = await this.recoverPaperflyByReference(client, input.merchantOrderId).catch(() => null);
          if (recovered) result = recovered;
          else if (paperflyAmbiguousFailure(message)) {
            throw new Error(`BOOKING_UNKNOWN: Paperfly did not confirm this booking (${message.slice(0, 200)}). Check the reference before retrying.`);
          } else throw error;
        }
        const row = result as { success?: { tracking_number?: string; barcode?: string } };
        const tracking = String(row.success?.tracking_number ?? row.success?.barcode ?? "");
        return {
          consignmentId: tracking,
          trackingNumber: tracking,
          trackingUrl: tracking ? `https://www.paperfly.com.bd/track/${tracking}` : null,
          codAmountPaisa: input.codAmountPaisa,
          deliveryChargePaisa: null,
          providerStatus: null,
          raw: result,
        };
      }
      case "ECOURIER": {
        if (!input.recipientCity?.trim() || !input.recipientThana?.trim() || !input.recipientArea?.trim()) {
          throw new Error("EcoCourier needs the recipient city, thana and area. Complete the delivery address or add the EcoCourier location details in Seller settings first.");
        }
        const result = this.unwrap(
          await client.createEcourierOrder({
            recipient_name: input.recipientName,
            recipient_mobile: input.recipientPhone,
            recipient_city: input.recipientCity ?? "",
            recipient_thana: input.recipientThana ?? input.recipientArea ?? "",
            recipient_area: input.recipientArea ?? input.recipientThana ?? "",
            recipient_address: input.recipientAddress,
            package_code: input.merchantOrderId,
            product_price: codTaka,
            payment_method: input.codAmountPaisa > 0n ? "COD" : "Cash",
            recipient_zip: input.recipientZip ?? "",
            number_of_item: input.itemQuantity,
            comments: input.itemDescription,
          }),
          provider,
        );
        const row = result as { ID?: string; message?: string };
        const ref = String(row.ID ?? "");
        if (ref && /error|fail/i.test(String(row.message ?? ""))) throw new Error(`EcoCourier rejected the booking: ${row.message}`);
        return {
          consignmentId: ref,
          trackingNumber: ref,
          trackingUrl: ref ? `https://ecourier.com.bd/track/${ref}` : null,
          codAmountPaisa: input.codAmountPaisa,
          deliveryChargePaisa: null,
          providerStatus: row.message ?? null,
          raw: result,
        };
      }
    }
    void slug;
    throw new Error(`Unknown courier provider: ${provider}`);
  }

  /** Cancel a booked parcel where the courier supports it. */
  async cancel(provider: CourierProvider, consignmentId: string, reason: string, merchantOrderId?: string, credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<void> {
    const client = await this.buildClient([provider], credentialOverrides);
    switch (provider) {
      case "STEADFAST": {
        // Steadfast has no cancel call; the return request brings the
        // parcel back. Send invoice alongside so it resolves even when
        // the numeric consignment id was not kept.
        await this.unwrap(
          await client.createSteadfastReturnRequest({
            consignment_id: consignmentId && !Number.isNaN(Number(consignmentId)) ? Number(consignmentId) : undefined,
            invoice: merchantOrderId ?? undefined,
            reason,
          }),
          provider,
        );
        return;
      }
      case "CARRYBEE":
        this.unwrap(await client.cancelCarrybeeOrder(consignmentId, reason), provider);
        return;
      case "PAPERFLY":
        this.unwrap(await client.cancelPaperflyOrder(merchantOrderId ?? consignmentId), provider);
        return;
      case "ECOURIER":
        this.unwrap(await client.cancelEcourierOrder(consignmentId, reason), provider);
        return;
      case "REDX": {
        this.unwrap(await client.updateParcel(consignmentId, { property_name: "status", new_value: "cancelled", reason }), provider);
        return;
      }
      case "PATHAO":
        throw new Error("Pathao does not expose a parcel cancellation call. Cancel it from the Pathao merchant panel.");
    }
  }

  /** Live status for one booked parcel, mapped to ANAN shipment statuses. */
  async fetchStatus(provider: CourierProvider, consignmentId: string, merchantOrderId?: string, credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<CourierStatusUpdate> {
    const client = await this.buildClient([provider], credentialOverrides);
    switch (provider) {
      case "STEADFAST": {
        // Prefer the invoice lookup: it works even when only the merchant
        // reference was kept, and the response carries the same
        // delivery_status word the doc lists.
        let statusText = "";
        if (merchantOrderId) {
          const byInvoice = this.unwrap(await client.statusByInvoice(merchantOrderId), provider);
          statusText = String((byInvoice as { delivery_status?: string }).delivery_status ?? "");
        }
        if (!statusText && consignmentId) {
          const result = this.unwrap(await client.getOrderStatus({ provider: "steadfast", data: { consignment_id: consignmentId } }), provider);
          const row = result as { delivery_status?: string; status?: number | string };
          statusText = String(row.delivery_status ?? row.status ?? "");
        }
        return mapProviderStatus(provider, statusText);
      }
      case "PATHAO":
        throw new Error("Pathao status is read through fetchPathaoStatus with the resolved Pathao account.");
      case "REDX": {
        // parcel/info shape comes as top-level { charge, status, pickup_location }
        // or, in some responses, wrapped as { parcel: { charge, status, ... } }.
        // Accept both. When parcel/info fails (sandbox 503), use track history
        // sentences and map them dynamically.
        try {
          const result = this.unwrap(await client.getParcelInfoByTrackingCode(consignmentId), provider);
          const statusText = redxParcelStatus(result);
          if (statusText) return mapProviderStatus(provider, statusText);
        } catch { /* fall through to the track history below */ }
        const track = this.unwrap(await client.trackParcelByTrackingCode(consignmentId), provider) as { tracking?: Array<{ message_en?: string; message_bn?: string }> };
        const history = Array.isArray(track.tracking) ? track.tracking : [];
        const latest = history.length ? String(history[history.length - 1]?.message_en ?? history[history.length - 1]?.message_bn ?? "") : "";
        return mapProviderStatus(provider, latest, latest || null);
      }
      case "CARRYBEE": {
        const result = this.unwrap(await client.getCarrybeeOrderDetails(consignmentId), provider);
        const row = result as { transfer_status?: string; payment_status?: string };
        return mapProviderStatus(provider, String(row.transfer_status ?? ""));
      }
      case "PAPERFLY": {
        const result = this.unwrap(await client.trackPaperflyOrder(merchantOrderId ?? consignmentId), provider);
        const row = result as { success?: { trackingStatus?: Array<Record<string, string | null>> } };
        const journey = row.success?.trackingStatus?.[0];
        if (!journey) return mapProviderStatus(provider, "");
        const latest =
          (journey.Returned && "RETURNED") ||
          (journey.Delivered && "DELIVERED") ||
          (journey.Partial && "DELIVERED") ||
          (journey.PickedForDelivery && "OUT_FOR_DELIVERY") ||
          (journey.ReceivedAtPoint && "IN_TRANSIT") ||
          (journey.inTransit && "IN_TRANSIT") ||
          (journey.Pick && "PICKED_UP") ||
          "LABEL_CREATED";
        return { providerStatus: String(latest), mapping: latest as CourierStatusUpdate["mapping"], description: null };
      }
      case "ECOURIER": {
        const result = this.unwrap(await client.trackEcourierOrder(merchantOrderId, consignmentId), provider);
        const row = result as { query_data?: Array<{ status?: string[][] }> | string };
        const first = Array.isArray(row.query_data) ? row.query_data[0] : null;
        const statusRow = first?.status?.[0];
        const status = Array.isArray(statusRow) ? String(statusRow[statusRow.length - 1] ?? "") : "";
        return mapProviderStatus(provider, status);
      }
    }
  }

  /**
   * Cheap connectivity probe for seller accounts: Paperfly has no ping
   * endpoint, so this asks for the tracking journey of a dummy reference.
   * A wrong username/password or paperflykey returns an error; a correct
   * one returns "no journey" (or a success-class response), which proves
   * the credentials work without booking anything.
   */
  async probeConnection(provider: CourierProvider, credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<void> {
    const client = await this.buildClient([provider], credentialOverrides);
    if (provider === "PAPERFLY") {
      this.unwrap(await client.trackPaperflyOrder("ANAN-CREDENTIAL-CHECK"), provider);
      return;
    }
    if (provider === "REDX") {
      // GET /areas needs the token and books nothing. A 401/403 here proves
      // the seller's token is wrong (or from the wrong environment).
      this.unwrap(await client.getRedXAreaList(), provider);
      return;
    }
    if (provider === "STEADFAST") {
      // GET /get_balance needs both keys and books nothing. A 401 here
      // proves the Api-Key/Secret-Key pair the seller saved is wrong.
      this.unwrap(await client.getSteadFastBalance(), provider);
      return;
    }
    throw new Error(`${provider} has no connection probe.`);
  }

  /**
   * Steadfast duplicate-invoice recovery: ask for the parcel booked under
   * this invoice and rebuild the booking-shaped result from it. Returns
   * null when Steadfast has no parcel for the invoice (a real failure).
   */
  private async recoverSteadfastByInvoice(client: RouteXpressInstance, invoice: string) {
    const byInvoice = this.unwrap(await client.statusByInvoice(invoice), "STEADFAST");
    const row = byInvoice as { consignment_id?: number | string; tracking_code?: string; delivery_status?: string; status?: number | string };
    if (!row.consignment_id && !row.tracking_code) return null;
    return {
      consignment_id: row.consignment_id ?? "",
      tracking_code: String(row.tracking_code ?? row.consignment_id ?? ""),
      status: row.delivery_status ?? String(row.status ?? ""),
    };
  }

  /**
   * Paperfly ambiguous-booking recovery: look the reference up with the
   * documented tracking call. Returns a booking-shaped result when the parcel
   * exists, null when Paperfly has no parcel for the reference.
   */
  private async recoverPaperflyByReference(client: RouteXpressInstance, reference: string) {
    const result = this.unwrap(await client.trackPaperflyOrder(reference), "PAPERFLY");
    const row = result as { success?: { trackingStatus?: Array<Record<string, string | null>>; tracking_number?: string; barcode?: string } };
    const tracking = String(row.success?.tracking_number ?? row.success?.barcode ?? "");
    const journey = row.success?.trackingStatus?.[0];
    if (!tracking && !journey) return null;
    return {
      success: {
        tracking_number: tracking,
        barcode: String(row.success?.barcode ?? tracking),
      },
    };
  }

  /** One pickup store on the seller's own RedX account (area_id for quotes). */
  async redxStoreInfo(storeId: string, credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<{ id: number; name: string; address: string; areaName?: string; areaId?: number; phone?: string }> {
    const client = await this.buildClient(["REDX"], credentialOverrides);
    return this.parseRedxStoreInfo(this.unwrap(await client.getPickupStoreInfo(String(storeId)), "REDX"));
  }

  private parseRedxStoreInfo(result: unknown) {
    if (!result || typeof result !== "object") throw new Error("REDX did not return the pickup store.");
    const row = result as { id?: number | string; name?: string; address?: string; area_name?: string; area_id?: number | string; phone?: string; pickup_store?: { id?: number | string; name?: string; address?: string; area_name?: string; area_id?: number | string; phone?: string } };
    const s = row.pickup_store ?? row;
    const id = Number(s.id ?? 0);
    if (!id) throw new Error("REDX did not return the pickup store ID.");
    const areaId = Number(s.area_id);
    return { id, name: String(s.name ?? ""), address: String(s.address ?? ""), ...(s.area_name ? { areaName: String(s.area_name) } : {}), ...(Number.isFinite(areaId) && areaId > 0 ? { areaId } : {}), ...(s.phone ? { phone: String(s.phone) } : {}) };
  }

  /** parcel/info charge fallback: quote charge via charge_calculator. */
  async redxQuoteFallback(client: RouteXpressInstance, input: { deliveryAreaId: number; storeId?: string; codAmountPaisa: bigint; weightGrams?: number | null }): Promise<bigint | null> {
    try {
      const pickupAreaId = await this.redxPickupAreaId(client, input.storeId);
      if (!pickupAreaId) return null;
      const result = this.unwrap(await client.calculateRedXPrice({
        delivery_area_id: input.deliveryAreaId,
        pickup_area_id: pickupAreaId,
        cash_collection_amount: Math.round(Number(input.codAmountPaisa) / 100),
        weight: input.weightGrams && input.weightGrams > 0 ? Math.round(input.weightGrams) : 500,
      }), "REDX") as { deliveryCharge?: unknown; codCharge?: unknown };
      const delivery = takaToPaisa(result.deliveryCharge);
      if (delivery === null) return null;
      return delivery;
    } catch { return null; }
  }

  private async redxPickupAreaId(client: RouteXpressInstance, storeId?: string): Promise<number | null> {
    if (!storeId) return null;
    try {
      const info = this.parseRedxStoreInfo(this.unwrap(await client.getPickupStoreInfo(String(storeId)), "REDX"));
      return info.areaId ?? null;
    } catch { return null; }
  }

  /** RedX delivery areas for one seller token (option list in Seller settings). */
  async redxAreas(credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>, filter?: { postCode?: string; districtName?: string }): Promise<Array<{ id: number; name: string; postCode?: number; divisionName?: string }>> {
    const client = await this.buildClient(["REDX"], credentialOverrides);
    const result = filter?.postCode
      ? this.unwrap(await client.getResXAreabyPostcode(filter.postCode), "REDX")
      : filter?.districtName
        ? this.unwrap(await client.getRedXAreaBYDistrict_name(filter.districtName), "REDX")
        : this.unwrap(await client.getRedXAreaList(), "REDX");
    const rows = ((result as { areas?: unknown[] }).areas ?? []) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: Number(row.id ?? 0),
      name: String(row.name ?? ""),
      ...(typeof row.post_code === "number" ? { postCode: row.post_code } : {}),
      ...(typeof row.division_name === "string" ? { divisionName: row.division_name } : {}),
    })).filter((row) => row.id > 0 && row.name);
  }

  /** RedX pickup stores on the seller's own account. */
  async redxStores(credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<Array<{ id: number; name: string; address: string; areaName?: string; areaId?: number; phone?: string }>> {
    const client = await this.buildClient(["REDX"], credentialOverrides);
    const result = this.unwrap(await client.getRedXStores(), "REDX");
    const rows = ((result as { pickup_stores?: unknown[] }).pickup_stores ?? []) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: Number(row.id ?? 0),
      name: String(row.name ?? ""),
      address: String(row.address ?? ""),
      ...(typeof row.area_name === "string" ? { areaName: row.area_name } : {}),
      ...(typeof row.area_id === "number" ? { areaId: row.area_id } : {}),
      ...(typeof row.phone === "string" ? { phone: row.phone } : {}),
    })).filter((row) => row.id > 0);
  }

  /** Create one pickup store on the seller's own RedX account. */
  async createRedxStore(input: { name: string; phone: string; address: string; areaId: number }, credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<{ id: number; name: string }> {
    const client = await this.buildClient(["REDX"], credentialOverrides);
    const result = this.unwrap(await client.createRedXStore({ name: input.name, phone: input.phone, address: input.address, area_id: String(input.areaId) }), "REDX") as { id?: number; name?: string };
    if (!result.id) throw new Error("REDX did not return the new pickup store ID.");
    return { id: Number(result.id), name: String(result.name ?? input.name) };
  }

  /** Real RedX charge quote for the seller's account (delivery + COD fee). */
  async redxCharge(input: { deliveryAreaId: number; pickupAreaId: number; codAmountPaisa: bigint; weightGrams?: number | null }, credentialOverrides?: Partial<Record<CourierProvider, Record<string, string>>>): Promise<{ deliveryChargePaisa: bigint; codChargePaisa: bigint; totalPaisa: bigint }> {
    const client = await this.buildClient(["REDX"], credentialOverrides);
    const result = this.unwrap(
      await client.calculateRedXPrice({
        delivery_area_id: input.deliveryAreaId,
        pickup_area_id: input.pickupAreaId,
        cash_collection_amount: Math.round(Number(input.codAmountPaisa) / 100),
        weight: input.weightGrams && input.weightGrams > 0 ? Math.round(input.weightGrams) : 500,
      }),
      "REDX",
    ) as { deliveryCharge?: unknown; codCharge?: unknown };
    const delivery = takaToPaisa(result.deliveryCharge);
    const cod = takaToPaisa(result.codCharge) ?? 0n;
    if (delivery === null) throw new Error("REDX did not return a delivery charge for these areas.");
    return { deliveryChargePaisa: delivery, codChargePaisa: cod, totalPaisa: delivery + cod };
  }

  /**
   * Book one Pathao parcel through the single Pathao client with the token of
   * the resolved account (seller or central). Missing store/city/zone throws
   * before any network call.
   */
  async bookPathao(
    input: PathaoOrderInput,
    context: { baseUrl: string; token: string },
  ): Promise<CourierBooking> {
    if (!context.token) throw new Error("Pathao needs a merchant access token. The resolved account has none.");
    const payload = buildPathaoOrderPayload(input);
    const result = await this.pathao.createOrder(context.baseUrl, context.token, payload);
    if (!result.ok || !result.data) {
      throw new Error(result.message ?? "Pathao rejected the booking.");
    }
    const row = result.data;
    const consignment = String(row.consignment_id ?? "");
    return {
      consignmentId: consignment,
      trackingNumber: consignment,
      trackingUrl: consignment ? `https://pathao.com/track/${consignment}` : null,
      codAmountPaisa: input.codAmountPaisa,
      deliveryChargePaisa: row.delivery_fee != null ? BigInt(Math.round(Number(row.delivery_fee) * 100)) : null,
      providerStatus: row.order_status ?? null,
      raw: row,
    };
  }

  /** Live Pathao status through the single Pathao client. */
  async fetchPathaoStatus(consignmentId: string, context: { baseUrl: string; token: string }): Promise<CourierStatusUpdate> {
    if (!context.token) throw new Error("Pathao status needs the merchant access token.");
    const result = await this.pathao.orderInfo(context.baseUrl, context.token, consignmentId);
    if (!result.ok || !result.data) throw new Error(result.message ?? "Pathao did not return the order.");
    const row = result.data;
    const status = String(row.order_status ?? row.status ?? row.delivery_status ?? "");
    return mapProviderStatus("PATHAO", status);
  }

  /** Seller connection test: a real Pathao login that books nothing. */
  async testPathaoCredentials(credentials: Record<string, string>): Promise<void> {
    const environment = String(credentials.PATHAO_ENVIRONMENT ?? "").trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
    const result = await this.pathao.issueToken(pathaoBaseUrl(environment), credentials);
    if (!result.ok || !result.data?.access_token) {
      throw new Error(result.message ?? "Pathao did not return an access token.");
    }
  }

  // ------------------------------------------------------------ webhooks

  async verifyWebhook(
    provider: CourierProvider,
    body: string | object,
    headers: Record<string, string | undefined>,
  ): Promise<{ valid: boolean; error?: string }> {
    const setting = COURIER_WEBHOOK_SECRET_ENV[provider];
    const expected = (process.env[setting] ?? "").trim();
    if (!expected) return { valid: false, error: `${setting} is not set, so this webhook is closed.` };
    const client = await this.buildClient([provider]);

    try {
      switch (provider) {
        case "STEADFAST": {
          const handler = client.getSteadfastWebhook();
          const result = handler.verify(body, headers);
          return result;
        }
        case "PATHAO":
          // Verified locally with constant-time compare; no RouteXpress
          // Pathao client is built for this.
          return verifyPathaoWebhook({ body, headers, secret: expected });
        case "REDX": {
          const handler = client.getRedXWebhook();
          return handler.verify(body, headers);
        }
        case "CARRYBEE": {
          const handler = client.getCarrybeeWebhook();
          return handler.verify(body, headers);
        }
        case "PAPERFLY":
          // Verified locally with constant-time compare against the documented
          // PFL-Courier-Signature header (legacy header kept accepted). The
          // library handler reads a different header and uses `!==`.
          return verifyPaperflyWebhook({ headers, secret: expected });
        case "ECOURIER":
          // EcoCourier exposes no webhook; the status poll covers it.
          return { valid: false, error: "EcoCourier does not send webhooks." };
      }
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : "Webhook verification needs the courier credentials first." };
    }
  }

  /** Parse a verified webhook body into one normalized status update. */
  parseWebhook(provider: CourierProvider, body: unknown): { consignment: string; merchantOrderId: string | null; update: CourierStatusUpdate } | null {
    const record = (body ?? {}) as Record<string, unknown>;
    switch (provider) {
      case "STEADFAST": {
        const payload = record as unknown as SteadfastWebhookPayload;
        const statusText = payload.notification_type === "delivery_status" ? payload.status : "tracking_update";
        return {
          consignment: String((payload as { consignment_id?: unknown }).consignment_id ?? ""),
          merchantOrderId: String((payload as { invoice?: unknown }).invoice ?? "") || null,
          update: mapProviderStatus(provider, String(statusText), String((payload as { tracking_message?: unknown }).tracking_message ?? "") || null),
        };
      }
      case "PATHAO": {
        const payload = record as unknown as PathaoWebhookPayload;
        return {
          consignment: String(payload.consignment_id ?? ""),
          merchantOrderId: String(payload.merchant_order_id ?? "") || null,
          update: { providerStatus: String(payload.event ?? ""), mapping: pathaoEventMapping(payload.event), description: String((payload as { message?: unknown }).message ?? "") || null },
        };
      }
      case "REDX": {
        const payload = record as unknown as RedXWebhookPayload;
        return {
          consignment: String(payload.tracking_number ?? ""),
          merchantOrderId: String(payload.invoice_number ?? "") || null,
          update: mapProviderStatus(provider, String(payload.status ?? ""), String(payload.message_en ?? "") || null),
        };
      }
      case "CARRYBEE": {
        const payload = record as unknown as CarrybeeWebhookPayload;
        return {
          consignment: String(payload.consignment_id ?? ""),
          merchantOrderId: String(payload.merchant_order_id ?? "") || null,
          update: mapProviderStatus(provider, String(payload.event ?? ""), String(payload.remarks ?? payload.reason ?? "") || null),
        };
      }
      case "PAPERFLY": {
        const payload = record as unknown as PaperflyWebhookPayload;
        const data = payload.data ?? ({} as PaperflyWebhookPayload["data"]);
        const event = String(payload.event ?? "");
        const mapping = paperflyEventMapping(event || data.status);
        return {
          consignment: String(data.barcode ?? data.order_number ?? ""),
          merchantOrderId: String(data.merchant_order_reference ?? "") || null,
          // Event names are mapped on purpose (parcel.partial and parcel.exchange
          // are delivery outcomes). An unknown event stays UNKNOWN.
          update: { providerStatus: event || String(data.status ?? ""), mapping, description: String(data.journey ?? "") || null },
        };
      }
      case "ECOURIER":
        return null;
    }
  }
}

export const COURIER_WEBHOOK_SECRET_ENV: Record<CourierProvider, string> = {
  STEADFAST: "STEADFAST_WEBHOOK_SECRET",
  PATHAO: "PATHAO_WEBHOOK_INTEGRATION_SECRET",
  REDX: "REDX_WEBHOOK_ACCESS_TOKEN",
  CARRYBEE: "CARRYBEE_WEBHOOK_SECRET",
  PAPERFLY: "PAPERFLY_WEBHOOK_SECRET",
  ECOURIER: "ECOURIER_WEBHOOK_SECRET",
};

export function redxParcelChargePaisa(info: unknown): bigint | null {
  if (!info || typeof info !== "object") return null;
  const row = info as { charge?: unknown; delivery_charge?: unknown; parcel?: { charge?: unknown; delivery_charge?: unknown } | null };
  return takaToPaisa(row.parcel?.charge ?? row.parcel?.delivery_charge ?? row.charge ?? row.delivery_charge);
}

export function redxParcelStatus(info: unknown): string {
  if (!info || typeof info !== "object") return "";
  const row = info as { status?: unknown; parcel?: { status?: unknown } | null };
  return String(row.parcel?.status ?? row.status ?? "");
}

/**
 * Map every courier's own status vocabulary onto the ANAN shipment statuses.
 * Unknown words stay UNKNOWN, so a new courier status never silently marks a
 * parcel delivered.
 */
export function mapProviderStatus(provider: CourierProvider, rawStatus: string, description?: string | null): CourierStatusUpdate {
  return provider === "REDX" ? mapRedxStatus(rawStatus, description) : mapGenericStatus(rawStatus, description);
}

function mapRedxStatus(rawStatus: string, description?: string | null): CourierStatusUpdate {
  const raw = String(rawStatus ?? "").trim();
  const text = raw.toLowerCase().replace(/[_\-\s]+/g, "-");
  const sentence = raw.toLowerCase();
  /** Match on whole hyphen tokens/words so "paid" inside another word can never look like delivery. */
  const contains = (...words: string[]) => words.some((w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(sentence));
  if (text === "ready-for-delivery" || text === "pickup-pending") return redxOut(raw, "PICKED_UP", description);
  if (text === "delivery-in-progress") return redxOut(raw, "OUT_FOR_DELIVERY", description);
  if (text === "agent-hold") return redxOut(raw, "LABEL_CREATED", description);
  if (text === "agent-returning") return redxOut(raw, "RETURNED", description);
  if (text === "agent-area-change") return redxOut(raw, "IN_TRANSIT", description);
  if (text === "paid") return redxOut(raw, "UNKNOWN", description);
  if (text === "delivered" || text === "partial-delivered" || text === "partially-delivered") return redxOut(raw, "DELIVERED", description);
  if (text === "returned") return redxOut(raw, "RETURNED", description);
  if (text === "cancelled" || text === "canceled") return redxOut(raw, "DELIVERY_FAILED", description);
  // Track-history sentences from parcel/track (dynamic fallback when
  // parcel/info is down). A sentence only proves a status when it says the
  // event clearly, e.g. "Parcel has been delivered to Muhammad Sakib".
  if (contains("undelivered", "failed")) return redxOut(raw, "DELIVERY_FAILED", description);
  if (contains("cancelled", "canceled", "cancellation")) return redxOut(raw, "DELIVERY_FAILED", description);
  if (contains("returned", "returning")) return redxOut(raw, "RETURNED", description);
  if (contains("delivered")) return redxOut(raw, "DELIVERED", description);
  if (contains("out for delivery", "for delivery")) return redxOut(raw, "OUT_FOR_DELIVERY", description);
  if (contains("picked up", "pickup", "collected from", "received from the merchant")) return redxOut(raw, "PICKED_UP", description);
  if (contains("in transit", "on the way", "sorting", "received at", "hub")) return redxOut(raw, "IN_TRANSIT", description);
  if (contains("created", "pending", "booked", "label", "hold")) return redxOut(raw, "LABEL_CREATED", description);
  return redxOut(raw, "UNKNOWN", description);
}

function redxOut(raw: string, mapping: CourierStatusUpdate["mapping"], description?: string | null): CourierStatusUpdate {
  return { providerStatus: String(raw ?? ""), mapping, description: description ?? (String(raw ?? "").trim() || null) };
}

function mapGenericStatus(rawStatus: string, description?: string | null): CourierStatusUpdate {
  const text = String(rawStatus ?? "").trim().toLowerCase().replace(/[_\-\s]+/g, " ");
  const has = (...words: string[]) => words.some((w) => text.includes(w));

  // Steadfast marks rider-reported outcomes "pending": delivered_
  // approval_pending means the rider said yes but Steadfast accounts has
  // not confirmed it. Never settle books on it — keep the parcel in
  // transit until the confirmed word (delivered / partial / cancelled)
  // arrives. Same guard for partial/cancelled approval-pending words.
  const approvalPending = has("approval pending", "awaiting confirmation");

  let mapping: CourierStatusUpdate["mapping"] = "UNKNOWN";
  if (approvalPending) mapping = "IN_TRANSIT";
  else if (has("return received", "cancelled return received")) mapping = "RETURNED";
  else if (has("partial delivered", "partially delivered")) mapping = "DELIVERED";
  else if (has("delivered")) mapping = "DELIVERED";
  else if (has("return received", "cancelled return received", "returned to merchant")) mapping = "RETURNED";
  else if (has("return", "returned")) mapping = "RETURNED";
  else if (has("cancelled", "canceled")) mapping = "DELIVERY_FAILED";
  else if (has("delivery failed", "failed")) mapping = "DELIVERY_FAILED";
  else if (has("out for delivery", "assigned for delivery", "picked for delivery", "delivery in progress", "pickedupfordelivery")) mapping = "OUT_FOR_DELIVERY";
  else if (has("in transit", "intransit", "on the way", "at sorting", "received at", "ready for delivery")) mapping = "IN_TRANSIT";
  else if (has("picked", "pickup")) mapping = "PICKED_UP";
  else if (has("created", "pending", "label", "booked", "hold", "on hold", "in review")) mapping = "LABEL_CREATED";

  return {
    providerStatus: String(rawStatus ?? ""),
    mapping,
    description: description ?? (String(rawStatus ?? "").trim() || null),
  };
}
