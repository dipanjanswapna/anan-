import {
  buildSteadfastOrderPayload,
  missingSteadfastFields,
  steadfastAuthHeaders,
  steadfastHealth,
  steadfastStatusMapping,
  validateSteadfastOrder,
} from "./steadfast-rules";

describe("Steadfast pure rules", () => {
  const base = {
    invoice: "ANAN-SO-10001",
    recipientName: "Jahid Hasan",
    recipientPhone: "01712345678",
    recipientAddress: "Dhanmondi, Dhaka",
    codAmountPaisa: 106000n,
  };

  it("requires both credentials and builds auth headers", () => {
    expect(missingSteadfastFields({ STEADFAST_API_KEY: "a" })).toEqual(["STEADFAST_API_SECRET"]);
    expect(steadfastAuthHeaders({ STEADFAST_API_KEY: "a", STEADFAST_API_SECRET: "b" })).toEqual({
      "Api-Key": "a",
      "Secret-Key": "b",
      accept: "application/json",
    });
    expect(() => steadfastAuthHeaders({ STEADFAST_API_KEY: "a" })).toThrow();
  });

  it("builds only documented fields, COD in taka, note only when present", () => {
    expect(buildSteadfastOrderPayload(base)).toEqual({
      invoice: "ANAN-SO-10001",
      recipient_name: "Jahid Hasan",
      recipient_phone: "01712345678",
      recipient_address: "Dhanmondi, Dhaka",
      cod_amount: 1060,
    });
    expect(buildSteadfastOrderPayload({ ...base, note: " Call first " })).toMatchObject({ note: "Call first" });
  });

  it("refuses over-long or empty fields before any call", () => {
    const errors = validateSteadfastOrder({ ...base, invoice: "x".repeat(101), recipientAddress: "" });
    expect(errors.join(" ")).toContain("Invoice");
    expect(errors.join(" ")).toContain("Recipient address");
    expect(() => buildSteadfastOrderPayload({ ...base, recipientName: "" })).toThrow();
    expect(() => buildSteadfastOrderPayload({ ...base, note: "n".repeat(481) })).toThrow();
  });

  it("keeps approval-pending words as in transit, never delivered", () => {
    expect(steadfastStatusMapping("delivered_approval_pending")).toBe("IN_TRANSIT");
    expect(steadfastStatusMapping("cancelled_approval_pending")).toBe("IN_TRANSIT");
    expect(steadfastStatusMapping("delivered")).toBe("DELIVERED");
    expect(steadfastStatusMapping("cancelled")).toBe("DELIVERY_FAILED");
    expect(steadfastStatusMapping("pending")).toBe("LABEL_CREATED");
    expect(steadfastStatusMapping("something else")).toBe("UNKNOWN");
  });

  it("is never OK without a real test", () => {
    expect(steadfastHealth({ hasCredentials: false })).toBe("MISSING");
    expect(steadfastHealth({ hasCredentials: true })).toBe("UNTESTED");
    expect(steadfastHealth({ hasCredentials: true, lastTestedAt: new Date(), lastTestError: "x" })).toBe("FAILED");
    expect(steadfastHealth({ hasCredentials: true, lastTestedAt: new Date(), lastTestError: null })).toBe("OK");
  });
});
