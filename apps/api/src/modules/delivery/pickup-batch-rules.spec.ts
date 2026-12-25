import { normalizeHandoverNote, normalizePickupBatch } from "./pickup-batch-rules";

describe("pickup batch rules", () => {
  it("trims, drops blanks and removes duplicate ids", () => {
    expect(normalizePickupBatch({ shipmentIds: [" a ", "a", "", "b"] })).toEqual({
      shipmentIds: ["a", "b"],
      pickupAddressId: null,
      note: null,
    });
  });

  it("refuses an empty selection", () => {
    expect(() => normalizePickupBatch({ shipmentIds: ["", "  "] })).toThrow();
    expect(() => normalizePickupBatch(null)).toThrow();
  });

  it("refuses more than 100 parcels", () => {
    const ids = Array.from({ length: 101 }, (_, index) => `s${index}`);
    expect(() => normalizePickupBatch({ shipmentIds: ids })).toThrow();
    expect(normalizePickupBatch({ shipmentIds: ids.slice(0, 100) }).shipmentIds).toHaveLength(100);
  });

  it("keeps the pickup address and trims the note", () => {
    expect(normalizePickupBatch({ shipmentIds: ["a"], pickupAddressId: " p1 ", note: "  call first  " })).toEqual({
      shipmentIds: ["a"],
      pickupAddressId: "p1",
      note: "call first",
    });
  });

  it("refuses an over-long batch note and handover note", () => {
    expect(() => normalizePickupBatch({ shipmentIds: ["a"], note: "x".repeat(301) })).toThrow();
    expect(() => normalizeHandoverNote("x".repeat(301))).toThrow();
    expect(normalizeHandoverNote("  handed to rider  ")).toBe("handed to rider");
  });
});
