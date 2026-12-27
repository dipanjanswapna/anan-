import { validateReturnItems } from "./return-request-rules";

describe("validateReturnItems", () => {
  const available = [
    { id: "item-1", quantity: 3 },
    { id: "item-2", quantity: 1 },
  ];

  it("returns all items at full quantity when no lines are supplied", () => {
    const result = validateReturnItems(available, undefined);
    expect(result).toEqual({
      ok: true,
      items: [
        { orderItemId: "item-1", quantity: 3 },
        { orderItemId: "item-2", quantity: 1 },
      ],
    });
  });

  it("accepts a valid subset with partial quantities", () => {
    const result = validateReturnItems(available, [
      { orderItemId: "item-1", quantity: 2 },
    ]);
    expect(result).toEqual({ ok: true, items: [{ orderItemId: "item-1", quantity: 2 }] });
  });

  it("rejects an unknown order item", () => {
    const result = validateReturnItems(available, [{ orderItemId: "nope", quantity: 1 }]);
    expect(result.ok).toBe(false);
  });

  it("rejects a quantity above what was bought", () => {
    const result = validateReturnItems(available, [{ orderItemId: "item-2", quantity: 2 }]);
    expect(result.ok).toBe(false);
  });

  it("rejects a non-positive quantity", () => {
    const result = validateReturnItems(available, [{ orderItemId: "item-1", quantity: 0 }]);
    expect(result.ok).toBe(false);
  });

  it("collapses duplicate lines and checks the total", () => {
    const result = validateReturnItems(available, [
      { orderItemId: "item-1", quantity: 2 },
      { orderItemId: "item-1", quantity: 2 },
    ]);
    expect(result.ok).toBe(false);
  });

  it("accounts for already-returned quantities", () => {
    const result = validateReturnItems(available, [{ orderItemId: "item-1", quantity: 2 }], { "item-1": 2 });
    expect(result.ok).toBe(false);
    const ok = validateReturnItems(available, [{ orderItemId: "item-1", quantity: 1 }], { "item-1": 2 });
    expect(ok).toEqual({ ok: true, items: [{ orderItemId: "item-1", quantity: 1 }] });
  });

  it("refuses when everything is already returned", () => {
    const result = validateReturnItems(available, undefined, { "item-1": 3, "item-2": 1 });
    expect(result.ok).toBe(false);
  });
});
