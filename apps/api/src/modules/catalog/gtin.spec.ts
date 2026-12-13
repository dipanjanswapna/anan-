import { gtinCheckDigit, isValidGtin, withGtinCheckDigit } from "./gtin";

describe("GTIN check digit", () => {
  it("accepts known-valid codes of every length", () => {
    expect(isValidGtin("4006381333931")).toBe(true); // EAN-13 (Wikipedia sample)
    expect(isValidGtin("036000291452")).toBe(true); // UPC-A sample
    expect(isValidGtin("96385074")).toBe(true); // EAN-8 sample
    expect(isValidGtin("04006381333931")).toBe(true); // ITF-14 of the EAN-13
  });

  it("rejects a wrong check digit", () => {
    expect(isValidGtin("4006381333932")).toBe(false);
    expect(isValidGtin("036000291453")).toBe(false);
  });

  it("computes the check digit", () => {
    expect(gtinCheckDigit("400638133393")).toBe("1");
    expect(withGtinCheckDigit("400638133393")).toBe("4006381333931");
    expect(isValidGtin(withGtinCheckDigit("890123456789"))).toBe(true);
  });

  it("rejects bad lengths and non-digits", () => {
    expect(isValidGtin("1234567")).toBe(false);
    expect(isValidGtin("123456789")).toBe(false);
    expect(isValidGtin("400638133393A")).toBe(false);
    expect(isValidGtin("")).toBe(false);
  });
});
