import { staffCan, staffCanDoOwnerAction, vacationActive } from "./staff-rules";
describe("shop staff hard limits", () => {
  it("order staff cannot see finance or payout", () => {
    expect(staffCan({ isOwner: false, rolePreset: "ORDER" }, "finance", "view")).toBe(false);
    expect(staffCan({ isOwner: false, rolePreset: "ORDER" }, "orders", "edit")).toBe(true);
  });
  it("accounts staff finance view only, no edit", () => {
    expect(staffCan({ isOwner: false, rolePreset: "FINANCE" }, "finance", "view")).toBe(true);
    expect(staffCan({ isOwner: false, rolePreset: "FINANCE" }, "finance", "edit")).toBe(false);
    expect(staffCan({ isOwner: false, rolePreset: "FINANCE" }, "products", "view")).toBe(false);
  });
  it("manager cannot do owner-only actions", () => {
    for (const a of ["payout", "bank-change", "shop-delete", "owner-transfer", "commission", "delivery-credentials", "staff-invite"])
      expect(staffCanDoOwnerAction(false, a)).toBe(false);
    expect(staffCanDoOwnerAction(true, "payout")).toBe(true);
  });
  it("revoked/suspended staff blocked immediately", () => {
    expect(staffCan({ isOwner: false, rolePreset: "MANAGER", status: "REVOKED" }, "orders", "view")).toBe(false);
    expect(staffCan({ isOwner: false, rolePreset: "MANAGER", status: "SUSPENDED" }, "orders", "view")).toBe(false);
  });
  it("custom toggles respected", () => {
    const custom = { chat: { view: true, edit: true } };
    expect(staffCan({ isOwner: false, rolePreset: "CUSTOM", permissionSet: custom }, "chat", "edit")).toBe(true);
    expect(staffCan({ isOwner: false, rolePreset: "CUSTOM", permissionSet: custom }, "orders", "view")).toBe(false);
  });
  it("vacation auto-reopens after end date", () => {
    const now = new Date("2027-01-10T00:00:00Z");
    expect(vacationActive({ vacationMode: true, vacationStartsAt: null, vacationEndsAt: new Date("2027-01-09T00:00:00Z") }, now)).toBe(false);
    expect(vacationActive({ vacationMode: true, vacationStartsAt: null, vacationEndsAt: new Date("2027-01-12T00:00:00Z") }, now)).toBe(true);
  });
});
