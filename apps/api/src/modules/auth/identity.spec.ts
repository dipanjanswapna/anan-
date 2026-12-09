import { isEmailShape, isVerifiablePhone, looksLikePhone, maskIdentifier, normalizeEmail, normalizePhoneKey } from "./identity";

describe("identity normalisation", () => {
  it("lower-cases and trims an email", () => {
    expect(normalizeEmail("  Ayesha@Example.COM ")).toBe("ayesha@example.com");
    expect(isEmailShape("ayesha@example.com")).toBe(true);
    expect(isEmailShape("not-an-email")).toBe(false);
  });

  it("maps every Bangladesh shape to one canonical number", () => {
    for (const input of ["01712345678", "+8801712345678", "8801712345678", "008801712345678"]) {
      expect(normalizePhoneKey(input)).toBe("+8801712345678");
    }
  });

  it("keeps a supported international number in E.164", () => {
    expect(normalizePhoneKey("+971501234567")).toBe("+971501234567");
    expect(isVerifiablePhone("+971501234567")).toBe(true);
  });

  it("accepts only numbers Anan can deliver to", () => {
    expect(isVerifiablePhone("01712345678")).toBe(true);
    expect(isVerifiablePhone("0123456789")).toBe(false);
    expect(isVerifiablePhone("hello")).toBe(false);
  });

  it("tells an email from a phone identifier", () => {
    expect(looksLikePhone("01712345678")).toBe(true);
    expect(looksLikePhone("ayesha@example.com")).toBe(false);
  });

  it("masks an identifier before it reaches an audit row", () => {
    expect(maskIdentifier("owner@anan.test")).toBe("o***@anan.test");
    expect(maskIdentifier("+8801712345678")).toBe("***5678");
  });
});
