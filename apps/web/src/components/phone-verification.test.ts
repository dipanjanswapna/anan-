import { describe, expect, it } from "vitest";
import { validateBdPhone } from "./phone-verification";

describe("validateBdPhone", () => {
  it("accepts Bangladeshi mobiles in local and international form", () => {
    expect(validateBdPhone("01712345678")).toBeNull();
    expect(validateBdPhone("+8801712345678")).toBeNull();
    expect(validateBdPhone("880 1712-345678")).toBeNull();
  });
  it("refuses empty, short and non-BD numbers with a fix-it note", () => {
    expect(validateBdPhone("")).toMatch(/required/);
    expect(validateBdPhone("017123")).toMatch(/01712345678/);
    expect(validateBdPhone("01212345678")).toMatch(/Bangladeshi/);
    expect(validateBdPhone("abcdefghijk")).toMatch(/Bangladeshi/);
  });
});
