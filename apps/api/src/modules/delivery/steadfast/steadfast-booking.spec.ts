import { parseSteadfastBooking } from "./steadfast-rules";

describe("Steadfast create_order reply", () => {
  it("reads the documented nested consignment", () => {
    expect(parseSteadfastBooking({ consignment: { consignment_id: 12345, tracking_code: "SF123", status: "in_review" } })).toEqual({
      consignmentId: "12345",
      trackingCode: "SF123",
      status: "in_review",
    });
  });

  it("accepts a flat reply", () => {
    expect(parseSteadfastBooking({ consignment_id: "77", tracking_code: "TRK77", status: "pending" })).toEqual({
      consignmentId: "77",
      trackingCode: "TRK77",
      status: "pending",
    });
  });

  it("refuses a reply with no id instead of storing a fake booking", () => {
    expect(() => parseSteadfastBooking({ status: "in_review" })).toThrow();
    expect(() => parseSteadfastBooking(null)).toThrow();
  });
});
