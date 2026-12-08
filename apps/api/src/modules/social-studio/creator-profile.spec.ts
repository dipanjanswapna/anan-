import { candidateHandles, displayNameFor, handleSeed } from "./creator-profile";

describe("creator identity provisioning", () => {
  it("derives a handle from the account name and strips unsafe characters", () => {
    expect(handleSeed({ id: "u1", name: "Nusrat Jahan!" })).toBe("nusrat_jahan");
    expect(handleSeed({ id: "u2", name: "  Rafi   Ahmed  " })).toBe("rafi_ahmed");
  });

  it("falls back to the e-mail local part, then the phone, then a generic handle", () => {
    expect(handleSeed({ id: "u3", email: "sabbir.styles@example.com" })).toBe("sabbir_styles");
    expect(handleSeed({ id: "u4", phone: "+8801700000105" })).toBe("anan_0105");
    expect(handleSeed({ id: "u5" })).toBe("anan_member");
  });

  it("always produces a handle the public profile DTO accepts (3-30 chars, starts alphanumeric)", () => {
    for (const user of [
      { id: "a", name: "Ⅰ" },
      { id: "b", name: "Å" },
      { id: "c", name: "_" },
      { id: "d", name: "x" },
      { id: "e", name: "a".repeat(80) },
    ]) {
      const handle = handleSeed(user);
      expect(handle.length).toBeGreaterThanOrEqual(3);
      expect(handle.length).toBeLessThanOrEqual(30);
      expect(handle).toMatch(/^[a-z0-9][a-z0-9_]+$/);
    }
  });

  it("keeps candidate suffixes unique and within the length limit", () => {
    const candidates = candidateHandles("a".repeat(24));
    expect(candidates[0]).toHaveLength(24);
    expect(candidates[1]).toBe(`${"a".repeat(22)}_2`);
    expect(new Set(candidates).size).toBe(candidates.length);
    for (const handle of candidates) expect(handle.length).toBeLessThanOrEqual(24);
  });

  it("uses a readable display name when the account has one", () => {
    expect(displayNameFor({ id: "u6", name: "Ayesha Rahman" })).toBe("Ayesha Rahman");
    expect(displayNameFor({ id: "u7" })).toBe("Anan Member");
  });
});
