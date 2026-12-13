import {
  base32Decode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  parseRecoveryCodes,
  serializeRecoveryCodes,
  totpCode,
  totpOtpAuthUri,
  verifyTotp,
} from "./mfa";

process.env.OTP_HASH_SECRET ||= "test-secret-for-mfa-spec";

// RFC 4226 Appendix D: secret "12345678901234567890" (ASCII), counter 0 → 755224.
const RFC_SECRET_B32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const RFC_AT = new Date(0); // counter 0 at the epoch

describe("TOTP codes", () => {
  it("matches the RFC 4226 test vector", () => {
    expect(base32Decode(RFC_SECRET_B32).toString("utf8")).toBe("12345678901234567890");
    expect(totpCode(RFC_SECRET_B32, RFC_AT)).toBe("755224");
  });

  it("verifies the current code and its immediate neighbours, rejects others", () => {
    const at = new Date("2026-12-13T10:00:00Z");
    expect(verifyTotp(RFC_SECRET_B32, totpCode(RFC_SECRET_B32, at), at)).toBe(true);
    const previous = new Date("2026-12-13T09:59:30Z"); // one step earlier
    expect(verifyTotp(RFC_SECRET_B32, totpCode(RFC_SECRET_B32, previous), at)).toBe(true);
    const far = new Date("2026-12-13T09:00:00Z");
    expect(verifyTotp(RFC_SECRET_B32, totpCode(RFC_SECRET_B32, far), at)).toBe(false);
    expect(verifyTotp(RFC_SECRET_B32, "000000", at)).toBe(false);
    expect(verifyTotp(RFC_SECRET_B32, "12345", at)).toBe(false);
    expect(verifyTotp("!!!not-base32!!!", "123456", at)).toBe(false);
  });

  it("builds an otpauth URI with issuer and digits", () => {
    const uri = totpOtpAuthUri(RFC_SECRET_B32, "owner@example.com");
    expect(uri).toContain("otpauth://totp/ANAN:");
    expect(uri).toContain(`secret=${RFC_SECRET_B32}`);
    expect(uri).toContain("digits=6");
    expect(uri).toContain("period=30");
  });
});

describe("secret storage", () => {
  it("encrypts and decrypts a generated secret", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const payload = encryptTotpSecret(secret);
    expect(payload).not.toContain(secret);
    expect(payload.split(".")).toHaveLength(4);
    expect(decryptTotpSecret(payload)).toBe(secret);
  });

  it("uses a fresh IV each time, so equal secrets store differently", () => {
    const secret = generateTotpSecret();
    expect(encryptTotpSecret(secret)).not.toBe(encryptTotpSecret(secret));
  });

  it("rejects a tampered payload", () => {
    const payload = encryptTotpSecret(generateTotpSecret());
    const parts = payload.split(".");
    parts[3] = Buffer.from("tampered-data").toString("base64url");
    expect(() => decryptTotpSecret(parts.join("."))).toThrow();
  });
});

describe("recovery codes", () => {
  it("generates formatted single-use codes", () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(new Set(codes).size).toBe(10);
  });

  it("hashes case- and dash-insensitively", () => {
    const [code] = generateRecoveryCodes(1);
    expect(hashRecoveryCode(code)).toBe(hashRecoveryCode(code.toLowerCase().replace("-", "")));
    expect(hashRecoveryCode(code)).not.toContain(code);
  });

  it("round-trips used/unused state through serialisation", () => {
    const [code] = generateRecoveryCodes(1);
    const usedAt = new Date("2026-12-13T10:00:00Z");
    const serialized = serializeRecoveryCodes([
      { hash: hashRecoveryCode(code), usedAt },
      { hash: hashRecoveryCode("ABCD-EFGH"), usedAt: null },
    ]);
    const parsed = parseRecoveryCodes(serialized);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].usedAt?.toISOString()).toBe(usedAt.toISOString());
    expect(parsed[1].usedAt).toBeNull();
    expect(parseRecoveryCodes(null)).toEqual([]);
    expect(parseRecoveryCodes("")).toEqual([]);
  });
});
