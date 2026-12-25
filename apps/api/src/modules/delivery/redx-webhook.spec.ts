/* eslint-disable @typescript-eslint/no-explicit-any */
import { ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { DeliveryService } from "./delivery.service";

/**
 * RedX webhook verification: the RedX document sends the credential in the
 * callback URL query string (`?token=`). These tests pin the documented path,
 * the header fallback, the closed-by-default route and the fact that the query
 * value is never written to the stored event.
 */

const SECRET = "redx-webhook-token-1";

function redxService(body: unknown, options: { settings?: unknown[] } = {}) {
  const claimed: Array<Record<string, unknown>> = [];
  const prisma: any = {
    courierWebhookEvent: {
      create: async ({ data }: any) => {
        claimed.push(data);
        return { id: "evt-1", processed: false };
      },
      findFirst: async () => null,
      update: async () => ({ count: 1 }),
    },
    courierShipment: { findFirst: async () => null },
  };
  const client: any = {
    verifyWebhook: jest.fn(async () => ({ valid: false, error: "library would reject this" })),
    parseWebhook: () => ({
      consignment: "RX-1",
      merchantOrderId: "ANAN-1",
      update: { providerStatus: "in-transit", mapping: "IN_TRANSIT", description: null },
    }),
  };
  const service = new DeliveryService(prisma, client, {} as never, {} as never, {} as never, {} as never);
  (service as any).settings = async () => options.settings ?? [];
  return { service, client, claimed };
}

describe("RedX webhook token check", () => {
  const original = process.env.REDX_WEBHOOK_ACCESS_TOKEN;
  beforeAll(() => {
    process.env.REDX_WEBHOOK_ACCESS_TOKEN = SECRET;
  });
  afterAll(() => {
    if (original === undefined) delete process.env.REDX_WEBHOOK_ACCESS_TOKEN;
    else process.env.REDX_WEBHOOK_ACCESS_TOKEN = original;
  });

  it("accepts the documented ?token= query value and stores only the body", async () => {
    const body = { tracking_number: "RX-1", status: "in-transit", message_en: "In transit" };
    const { service, client, claimed } = redxService(body);
    const result = await service.handleWebhook("redx", body, { "content-type": "application/json" }, { token: SECRET });
    expect(result).toMatchObject({ received: true, matched: false });
    expect(client.verifyWebhook).not.toHaveBeenCalled();
    expect(claimed).toHaveLength(1);
    expect(JSON.stringify(claimed[0])).not.toContain(SECRET);
  });

  it("refuses a wrong or missing query token", async () => {
    const body = { tracking_number: "RX-1", status: "in-transit" };
    const { service } = redxService(body);
    await expect(service.handleWebhook("redx", body, {}, { token: "wrong-token" })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.handleWebhook("redx", body, {}, {})).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("still accepts the API-ACCESS-TOKEN header as an additional form", async () => {
    const body = { tracking_number: "RX-1", status: "in-transit" };
    const { service } = redxService(body);
    const result = await service.handleWebhook("redx", body, { "api-access-token": `Bearer ${SECRET}` }, {});
    expect(result).toMatchObject({ received: true });
  });

  it("uses the Admin-saved secret over the env secret and stays closed when neither exists", async () => {
    const body = { tracking_number: "RX-1", status: "in-transit" };
    const saved = redxService(body, { settings: [{ provider: "REDX", webhookSecret: "saved-secret" }] });
    await expect(saved.service.handleWebhook("redx", body, {}, { token: SECRET })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(saved.service.handleWebhook("redx", body, {}, { token: "saved-secret" })).resolves.toMatchObject({ received: true });

    delete process.env.REDX_WEBHOOK_ACCESS_TOKEN;
    try {
      const closed = redxService(body);
      await expect(closed.service.handleWebhook("redx", body, {}, { token: SECRET })).rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      process.env.REDX_WEBHOOK_ACCESS_TOKEN = SECRET;
    }
  });
});
