import { validateCancellationItems } from "./cancellation-rules";

describe("validateCancellationItems", () => {
  const available = [
    { id: "item-1", quantity: 3 },
    { id: "item-2", quantity: 1 },
  ];

  it("cancels all items at full quantity when no lines are supplied", () => {
    const result = validateCancellationItems(available, undefined);
    expect(result).toEqual({
      ok: true,
      items: [
        { orderItemId: "item-1", quantity: 3 },
        { orderItemId: "item-2", quantity: 1 },
      ],
    });
  });

  it("accepts a valid subset with partial quantities", () => {
    const result = validateCancellationItems(available, [{ orderItemId: "item-1", quantity: 2 }]);
    expect(result).toEqual({ ok: true, items: [{ orderItemId: "item-1", quantity: 2 }] });
  });

  it("rejects an unknown order item", () => {
    const result = validateCancellationItems(available, [{ orderItemId: "nope", quantity: 1 }]);
    expect(result.ok).toBe(false);
  });

  it("rejects a quantity above what was ordered", () => {
    const result = validateCancellationItems(available, [{ orderItemId: "item-2", quantity: 2 }]);
    expect(result.ok).toBe(false);
  });

  it("rejects a non-positive quantity", () => {
    const result = validateCancellationItems(available, [{ orderItemId: "item-1", quantity: 0 }]);
    expect(result.ok).toBe(false);
  });

  it("collapses duplicate lines and checks the total", () => {
    const result = validateCancellationItems(available, [
      { orderItemId: "item-1", quantity: 2 },
      { orderItemId: "item-1", quantity: 2 },
    ]);
    expect(result.ok).toBe(false);
  });

  it("accounts for already-cancelled quantities", () => {
    const result = validateCancellationItems(available, [{ orderItemId: "item-1", quantity: 2 }], { "item-1": 2 });
    expect(result.ok).toBe(false);
    const ok = validateCancellationItems(available, [{ orderItemId: "item-1", quantity: 1 }], { "item-1": 2 });
    expect(ok).toEqual({ ok: true, items: [{ orderItemId: "item-1", quantity: 1 }] });
  });

  it("refuses when everything is already cancelled", () => {
    const result = validateCancellationItems(available, undefined, { "item-1": 3, "item-2": 1 });
    expect(result.ok).toBe(false);
  });
});
