import { CustomerNotificationHandler } from "./customer-notification.handler";

describe("CustomerNotificationHandler", () => {
  const prisma: any = {
    order: { findUnique: jest.fn() },
    customerNotification: { upsert: jest.fn() },
  };
  const sms: any = { isConfigured: jest.fn(), sendText: jest.fn(), provider: "mock" };
  const email: any = { isConfigured: jest.fn(), send: jest.fn(), providerName: () => "mock" };
  const handler = new CustomerNotificationHandler(prisma, sms, email);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.customerNotification.upsert.mockResolvedValue({ id: "n" });
    sms.provider = "mock";
    email.providerName = () => "mock";
  });

  function orderWith(user: Record<string, unknown>) {
    prisma.order.findUnique.mockResolvedValue({
      id: "order-1",
      userId: "user-1",
      user: { id: "user-1", name: "Asha", phone: "+8801700000000", email: "asha@example.com", ...user },
    });
  }

  it("sends SMS and email and records SENT rows with per-channel dedupe keys", async () => {
    orderWith({});
    sms.isConfigured.mockReturnValue(true);
    sms.sendText.mockResolvedValue(undefined);
    email.isConfigured.mockReturnValue(true);
    email.send.mockResolvedValue(undefined);

    await handler.notifyOrderPlaced("order-1", "123456", 3);

    expect(sms.sendText).toHaveBeenCalledWith("+8801700000000", expect.stringContaining("৳1,234.56"));
    expect(email.send).toHaveBeenCalledWith("asha@example.com", expect.stringContaining("order-1"), expect.stringContaining("Asha"));
    const creates = prisma.customerNotification.upsert.mock.calls.map((c: any[]) => c[0].create);
    expect(creates).toHaveLength(2);
    expect(creates[0]).toEqual(expect.objectContaining({ channel: "SMS", status: "SENT", dedupeKey: "customer-notif:order-1:SMS", sentAt: expect.any(Date) }));
    expect(creates[1]).toEqual(expect.objectContaining({ channel: "EMAIL", status: "SENT", dedupeKey: "customer-notif:order-1:EMAIL" }));
  });

  it("records SKIPPED and does not throw when providers are not configured", async () => {
    orderWith({});
    sms.isConfigured.mockReturnValue(false);
    email.isConfigured.mockReturnValue(false);

    await expect(handler.notifyOrderPlaced("order-1", "500", 1)).resolves.toBeUndefined();
    expect(sms.sendText).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
    const creates = prisma.customerNotification.upsert.mock.calls.map((c: any[]) => c[0].create);
    expect(creates).toHaveLength(2);
    expect(creates.every((c: any) => c.status === "SKIPPED")).toBe(true);
  });

  it("records SKIPPED for a channel with no recipient and still sends the other", async () => {
    orderWith({ phone: null });
    sms.isConfigured.mockReturnValue(true);
    email.isConfigured.mockReturnValue(true);
    email.send.mockResolvedValue(undefined);

    await handler.notifyOrderPlaced("order-1", "500", 1);
    expect(sms.sendText).not.toHaveBeenCalled();
    expect(email.send).toHaveBeenCalled();
    const creates = prisma.customerNotification.upsert.mock.calls.map((c: any[]) => c[0].create);
    expect(creates[0].status).toBe("SKIPPED");
    expect(creates[1].status).toBe("SENT");
  });

  it("records FAILED and rethrows when a configured SMS provider fails, so the outbox retries", async () => {
    orderWith({});
    sms.isConfigured.mockReturnValue(true);
    sms.sendText.mockRejectedValue(new Error("gateway down"));

    await expect(handler.notifyOrderPlaced("order-1", "500", 1)).rejects.toThrow("gateway down");
    const creates = prisma.customerNotification.upsert.mock.calls.map((c: any[]) => c[0].create);
    expect(creates).toHaveLength(1);
    expect(creates[0]).toEqual(expect.objectContaining({ channel: "SMS", status: "FAILED", error: "gateway down", sentAt: null }));
  });

  it("throws when the order does not exist instead of silently dropping the notification", async () => {
    prisma.order.findUnique.mockResolvedValue(null);
    await expect(handler.notifyOrderPlaced("missing", "500", 1)).rejects.toThrow("not found");
  });
});
