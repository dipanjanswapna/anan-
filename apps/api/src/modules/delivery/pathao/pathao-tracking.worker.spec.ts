import { PathaoTrackingWorker } from "./pathao-tracking.worker";

function build(rows: Array<{ id: string }>, handler: (id: string) => Promise<{ applied: boolean }>) {
  const prisma = {
    courierShipment: {
      findMany: jest.fn(async (args: Record<string, unknown>) => {
        expect((args.where as { provider?: string }).provider).toBe("PATHAO");
        return rows;
      }),
    },
  };
  const delivery = { refreshPathaoForWorker: jest.fn(handler) };
  return { worker: new PathaoTrackingWorker(prisma as never, delivery as never), prisma, delivery };
}

describe("PathaoTrackingWorker", () => {
  it("counts checked, updated and applied=false rows", async () => {
    const { worker, delivery } = build([{ id: "a" }, { id: "b" }], async (id) => ({ applied: id === "a" }));
    const result = await worker.runOnce();
    expect(result).toEqual({ checked: 2, updated: 1, failed: 0 });
    expect(delivery.refreshPathaoForWorker).toHaveBeenCalledTimes(2);
  });

  it("keeps going after one shipment fails", async () => {
    const { worker } = build([{ id: "a" }, { id: "b" }], async (id) => {
      if (id === "a") throw new Error("Pathao refused");
      return { applied: true };
    });
    const result = await worker.runOnce();
    expect(result).toEqual({ checked: 2, updated: 1, failed: 1 });
  });

  it("does nothing when the batch is empty", async () => {
    const { worker } = build([], async () => ({ applied: true }));
    expect(await worker.runOnce()).toEqual({ checked: 0, updated: 0, failed: 0 });
  });
});
