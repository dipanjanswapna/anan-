import { Prisma } from "@prisma/client";
import { PrismaService } from "./prisma.service";
import { withSerializableRetry } from "./serializable-retry";

describe("withSerializableRetry", () => {
  it("retries serialization conflicts with fresh transactions and bounded attempts", async () => {
    const transaction = jest.fn()
      .mockRejectedValueOnce({ code: "P2034" })
      .mockRejectedValueOnce({ code: "P2034" })
      .mockResolvedValueOnce("committed");
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    await expect(withSerializableRetry(prisma, async () => "unused")).resolves.toBe("committed");

    expect(transaction).toHaveBeenCalledTimes(3);
    for (const call of transaction.mock.calls) {
      expect(call[1]).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
  });

  it("does not retry non-serialization errors", async () => {
    const failure = { code: "P2002" };
    const transaction = jest.fn().mockRejectedValue(failure);
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    await expect(withSerializableRetry(prisma, async () => "unused")).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("stops after three serialization conflicts", async () => {
    const failure = { code: "P2034" };
    const transaction = jest.fn().mockRejectedValue(failure);
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    await expect(withSerializableRetry(prisma, async () => "unused")).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(3);
  });
});
