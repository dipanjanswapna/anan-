import { CustomerSmsDispatcher } from "./customer-sms-dispatcher.service";

function build(rows: Array<{ id: string; recipient: string; body: string }>, sms: { configured: boolean; fail?: boolean }) {
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  const prisma = {
    customerNotification: {
      findMany: jest.fn(async () => rows),
      updateMany: jest.fn(async (args: { where: { status?: string }; data: Record<string, unknown> }) => {
        if (args.where.status === "SENDING") return { count: 0 };
        return { count: 1 };
      }),
      update: jest.fn(async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push({ id: args.where.id, data: args.data });
        return {};
      }),
    },
  };
  const delivery = {
    isConfigured: () => sms.configured,
    provider: "bulksmsbd",
    sendText: jest.fn(async () => {
      if (sms.fail) throw new Error("gateway refused");
    }),
  };
  return { service: new CustomerSmsDispatcher(prisma as never, delivery as never), updates, delivery, prisma };
}

describe("CustomerSmsDispatcher", () => {
  it("claims the row before sending and marks it SENT", async () => {
    const { service, updates, delivery, prisma } = build([{ id: "n1", recipient: "01712345678", body: "Out for delivery" }], { configured: true });
    const result = await service.runOnce();
    expect(result).toEqual({ checked: 1, sent: 1, skipped: 0, failed: 0 });
    expect(prisma.customerNotification.updateMany).toHaveBeenCalledWith({ where: { id: "n1", status: "PENDING" }, data: expect.objectContaining({ status: "SENDING", error: null }) });
    expect(delivery.sendText).toHaveBeenCalledWith("01712345678", "Out for delivery");
    expect(updates[0].data).toMatchObject({ status: "SENT" });
  });

  it("marks a row SENT and records the provider when the gateway accepts", async () => {
    const { service, updates, delivery } = build([{ id: "n1", recipient: "01712345678", body: "Out for delivery" }], { configured: true });
    const result = await service.runOnce();
    expect(result).toEqual({ checked: 1, sent: 1, skipped: 0, failed: 0 });
    expect(delivery.sendText).toHaveBeenCalledWith("01712345678", "Out for delivery");
    expect(updates[0].data).toMatchObject({ status: "SENT", provider: "bulksmsbd", error: null });
  });

  it("marks SKIPPED when no SMS provider is configured", async () => {
    const { service, updates, delivery } = build([{ id: "n1", recipient: "01712345678", body: "x" }], { configured: false });
    const result = await service.runOnce();
    expect(result.skipped).toBe(1);
    expect(delivery.sendText).not.toHaveBeenCalled();
    expect(updates[0].data).toMatchObject({ status: "SKIPPED" });
  });

  it("marks SKIPPED when the row has no recipient", async () => {
    const { service, updates } = build([{ id: "n1", recipient: "  ", body: "x" }], { configured: true });
    expect((await service.runOnce()).skipped).toBe(1);
    expect(updates[0].data).toMatchObject({ status: "SKIPPED" });
  });

  it("marks FAILED on a gateway error and keeps the batch going", async () => {
    const { service, updates } = build(
      [{ id: "n1", recipient: "01712345678", body: "x" }, { id: "n2", recipient: "01812345678", body: "y" }],
      { configured: true, fail: true },
    );
    const result = await service.runOnce();
    expect(result).toEqual({ checked: 2, sent: 0, skipped: 0, failed: 2 });
    expect(updates.map((row) => row.data.status)).toEqual(["FAILED", "FAILED"]);
  });
});
