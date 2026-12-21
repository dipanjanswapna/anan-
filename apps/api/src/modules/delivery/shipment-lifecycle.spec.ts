import {
  canTransitionShipment,
  isShipmentStatus,
  isVerifiedDeliverySource,
  sellerManualMaySetStatus,
  shipmentTransition,
} from "./shipment-lifecycle";

describe("shipment lifecycle transition engine", () => {
  it("allows each documented forward step", () => {
    expect(canTransitionShipment("LABEL_CREATED", "PICKED_UP")).toBe(true);
    expect(canTransitionShipment("PICKED_UP", "IN_TRANSIT")).toBe(true);
    expect(canTransitionShipment("IN_TRANSIT", "OUT_FOR_DELIVERY")).toBe(true);
    expect(canTransitionShipment("OUT_FOR_DELIVERY", "DELIVERED")).toBe(true);
    expect(canTransitionShipment("OUT_FOR_DELIVERY", "DELIVERY_FAILED")).toBe(true);
    expect(canTransitionShipment("DELIVERY_FAILED", "OUT_FOR_DELIVERY")).toBe(true);
    expect(canTransitionShipment("DELIVERY_FAILED", "RETURNED")).toBe(true);
    expect(canTransitionShipment("DELIVERED", "DELIVERED")).toBe(true);
  });

  it("blocks regressions, terminal changes and direct failed-to-delivered jumps", () => {
    expect(canTransitionShipment("DELIVERED", "IN_TRANSIT")).toBe(false);
    expect(canTransitionShipment("RETURNED", "DELIVERED")).toBe(false);
    expect(canTransitionShipment("DELIVERY_FAILED", "DELIVERED")).toBe(false);
    expect(canTransitionShipment("LABEL_CREATED", "DELIVERED")).toBe(false);
    expect(canTransitionShipment("PICKED_UP", "OUT_FOR_DELIVERY")).toBe(false);
    expect(canTransitionShipment("OUT_FOR_DELIVERY", "IN_TRANSIT")).toBe(false);
  });

  it("only lets an explicit override bypass the map", () => {
    const blocked = shipmentTransition("DELIVERED", "IN_TRANSIT");
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain("DELIVERED");
    const override = shipmentTransition("DELIVERED", "IN_TRANSIT", { override: true });
    expect(override.allowed).toBe(true);
    expect(override.usedOverride).toBe(true);
  });

  it("never lets a seller set DELIVERED by hand", () => {
    expect(sellerManualMaySetStatus("DELIVERED")).toBe(false);
    expect(sellerManualMaySetStatus("PICKED_UP")).toBe(true);
    expect(sellerManualMaySetStatus("DELIVERY_FAILED")).toBe(true);
    expect(sellerManualMaySetStatus("RETURNED")).toBe(true);
  });

  it("recognises verified proof sources and lifecycle statuses", () => {
    expect(isVerifiedDeliverySource("COURIER_WEBHOOK")).toBe(true);
    expect(isVerifiedDeliverySource("RIDER_CONFIRMED")).toBe(true);
    expect(isVerifiedDeliverySource("SELLER_MANUAL")).toBe(false);
    expect(isShipmentStatus("UNKNOWN")).toBe(false);
    expect(isShipmentStatus("IN_TRANSIT")).toBe(true);
  });
});
