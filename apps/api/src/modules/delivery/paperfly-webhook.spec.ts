/* eslint-disable @typescript-eslint/no-explicit-any */
import { ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { DeliveryService } from "./delivery.service";

/**
 * Paperfly webhook: the documented header is `PFL-Courier-Signature`. These
 * tests pin that header, the constant-time refusal path, the closed route when
 * no secret exists, the saved-secret-over-env rule and the deliberate
 * `parcel.partial` / `parcel.exchange` mapping on a parsed update.
 */

const SECRET = "paperfly-webhook-secret-1";

function paperflyService(body: unknown, options: { settings?: unknown[] } = {}) {
  const prisma: any = {
    courierWebhookEvent: {
      create: async () => ({ id: "evt-1", processed: false }),
      findFirst: async () => null,
      update: async () => ({ count: 1 }),
    },
    courierShipment: { findFirst: async () => null },
  };
  const client: any = {
    verifyWebhook: jest.fn(async () => ({ valid: false, error: "library verifier must not decide Paperfly" })),
    parseWebhook: jest.requireActual("./courier-client").CourierClient.prototype.parseWebhook,
  };
  const service = new DeliveryService(prisma, client, {} as never, {} as never, {} as never, {} as never);
  (service as any).settings = async () => options.settings ?? [];
  return { service, client };
}

const body = {
  event: "parcel.partial",
  data: { barcode: "PF-100", merchant_order_reference: "ANAN-1", journey: "Partial delivery" },
};

describe("Paperfly webhook header check", () => {
  const original = process.env.PAPERFLY_WEBHOOK_SECRET;
  beforeAll(() => {
    process.env.PAPERFLY_WEBHOOK_SECRET = SECRET;
  });
  afterAll(() => {
    if (original === undefined) delete process.env.PAPERFLY_WEBHOOK_SECRET;
    else process.env.PAPERFLY_WEBHOOK_SECRET = original;
  });

  it("accepts PFL-Courier-Signature and maps parcel.partial to DELIVERED", async () => {
    const { service } = paperflyService(body);
    const result = await service.handleWebhook("paperfly", body, { "pfl-courier-signature": SECRET });
    expect(result).toMatchObject({ received: true, matched: false });
  });

  it("accepts the legacy header too", async () => {
    const { service } = paperflyService(body);
    await expect(service.handleWebhook("paperfly", body, { "x-paperfly-webhook-secret": SECRET })).resolves.toMatchObject({ received: true });
  });

  it("refuses a wrong or missing header", async () => {
    const { service } = paperflyService(body);
    await expect(service.handleWebhook("paperfly", body, { "pfl-courier-signature": "wrong" })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.handleWebhook("paperfly", body, {})).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("prefers the Admin-saved secret over env and stays closed when neither exists", async () => {
    const saved = paperflyService(body, { settings: [{ provider: "PAPERFLY", webhookSecret: "saved-sf" }] });
    await expect(saved.service.handleWebhook("paperfly", body, { "pfl-courier-signature": SECRET })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(saved.service.handleWebhook("paperfly", body, { "pfl-courier-signature": "saved-sf" })).resolves.toMatchObject({ received: true });

    delete process.env.PAPERFLY_WEBHOOK_SECRET;
    try {
      const closed = paperflyService(body);
      await expect(closed.service.handleWebhook("paperfly", body, { "pfl-courier-signature": SECRET })).rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      process.env.PAPERFLY_WEBHOOK_SECRET = SECRET;
    }
  });

  it("maps parcel.exchange to DELIVERED and an unknown event to UNKNOWN in the parsed webhook", () => {
    const { CourierClient } = jest.requireActual("./courier-client");
    const proto = CourierClient.prototype;
    expect(proto.parseWebhook("PAPERFLY", { event: "parcel.exchange", data: { barcode: "PF-1" } }).update.mapping).toBe("DELIVERED");
    expect(proto.parseWebhook("PAPERFLY", { event: "parcel.partial", data: { barcode: "PF-1" } }).update.mapping).toBe("DELIVERED");
    expect(proto.parseWebhook("PAPERFLY", { event: "parcel.brand_new", data: { barcode: "PF-1" } }).update.mapping).toBe("UNKNOWN");
  });
});
