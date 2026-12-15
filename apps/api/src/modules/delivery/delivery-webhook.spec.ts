/* eslint-disable @typescript-eslint/no-explicit-any */
import { NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { DeliveryService } from "./delivery.service";

/**
 * Courier webhook rules:
 * - no configured secret means the route stays closed;
 * - a wrong signature is refused;
 * - an identical retry is a no-op (replay protection);
 * - a different payload that repeats the same status is still applied;
 * - a storage failure is not disguised as a duplicate.
 */

const SECRET = "test-webhook-secret";

function build(overrides: { valid?: boolean; createError?: any } = {}) {
  const applied: Array<{ id: string; status: string }> = [];
  const seen = new Set<string>();
  const prisma: any = {
    courierWebhookEvent: {
      create: async ({ data }: any) => {
        if (overrides.createError) throw overrides.createError;
        if (seen.has(data.dedupeKey)) throw Object.assign(new Error("unique"), { code: "P2002" });
        seen.add(data.dedupeKey);
        return { id: `evt-${seen.size}`, ...data };
      },
      // A stored event is marked processed after a successful apply; the
      // handler reads it back to tell a finished replay from a retry that
      // still needs its update applied.
      findFirst: async ({ where }: any) => (seen.has(where.dedupeKey) ? { id: "evt-dupe", processed: true } : null),
      update: async () => ({ count: 1 }),
    },
    courierShipment: {
      findFirst: async () => ({ id: "ship-1" }),
    },
  };
  const client: any = {
    verifyWebhook: async () => (overrides.valid === false ? { valid: false, error: "Invalid signature." } : { valid: true }),
    parseWebhook: () => ({
      consignment: "C-100",
      merchantOrderId: "M-100",
      update: { providerStatus: "delivered", mapping: "DELIVERED", description: null },
    }),
  };
  const service = new DeliveryService(prisma, client, {} as never, {} as never);
  (service as any).settings = async () => [];
  jest.spyOn(service, "applyStatusUpdate").mockImplementation(async (shipmentId: string, update: any) => {
    applied.push({ id: shipmentId, status: update.mapping });
    return {} as never;
  });
  return { service, applied };
}

const headers = { "x-steadfast-signature": "sig" };

describe("courier webhook", () => {
  const original = process.env.STEADFAST_WEBHOOK_SECRET;
  beforeEach(() => {
    process.env.STEADFAST_WEBHOOK_SECRET = SECRET;
  });
  afterAll(() => {
    if (original === undefined) delete process.env.STEADFAST_WEBHOOK_SECRET;
    else process.env.STEADFAST_WEBHOOK_SECRET = original;
  });

  it("applies a verified update once", async () => {
    const { service, applied } = build();
    const result = await service.handleWebhook("steadfast", { consignment_id: "C-100", status: "delivered" }, headers);
    expect(result).toMatchObject({ received: true, matched: true });
    expect(applied).toHaveLength(1);
  });

  it("treats an identical retry as a duplicate", async () => {
    const { service, applied } = build();
    const body = { consignment_id: "C-100", status: "delivered" };
    await service.handleWebhook("steadfast", body, headers);
    const second = await service.handleWebhook("steadfast", body, headers);
    expect(second).toMatchObject({ duplicate: true });
    expect(applied).toHaveLength(1);
  });

  it("still applies a different payload that repeats the same status", async () => {
    const { service, applied } = build();
    await service.handleWebhook("steadfast", { consignment_id: "C-100", status: "delivered", note: "first" }, headers);
    const second = await service.handleWebhook("steadfast", { consignment_id: "C-100", status: "delivered", note: "second" }, headers);
    expect(second).toMatchObject({ matched: true });
    expect(applied).toHaveLength(2);
  });

  it("refuses a bad signature", async () => {
    const { service, applied } = build({ valid: false });
    await expect(service.handleWebhook("steadfast", { consignment_id: "C-100" }, headers)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(applied).toHaveLength(0);
  });

  it("keeps the route closed when no secret is configured", async () => {
    delete process.env.STEADFAST_WEBHOOK_SECRET;
    const { service } = build({ valid: false });
    await expect(service.handleWebhook("steadfast", { consignment_id: "C-100" }, headers)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it("refuses an unknown provider", async () => {
    const { service } = build();
    await expect(service.handleWebhook("not-a-courier", {}, headers)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("does not report a storage failure as a duplicate", async () => {
    const { service, applied } = build({ createError: new Error("connection reset") });
    await expect(service.handleWebhook("steadfast", { consignment_id: "C-100", status: "delivered" }, headers)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(applied).toHaveLength(0);
  });
});
