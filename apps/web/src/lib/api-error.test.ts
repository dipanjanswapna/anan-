import { describe, expect, it } from "vitest";
import { normalizeApiError } from "./api-error";
describe("normalizeApiError", () => {
  it("maps server field errors to Bangla inline errors", () => {
    const e = normalizeApiError(400, { fieldErrors: [{ field: "pin", messageEn: "Wrong PIN", messageBn: "PIN মিলছে না।" }] });
    expect(e.fieldErrors).toEqual([{ field: "pin", message: "PIN মিলছে না।" }]);
  });
  it("429 is a friendly wait, retryable", () => {
    const e = normalizeApiError(429, {});
    expect(e.message).toContain("অপেক্ষা"); expect(e.retryable).toBe(true);
  });
  it("never leaks stack/jargon", () => {
    const e = normalizeApiError(500, { message: "PrismaClientKnownRequestError stack trace" });
    expect(e.message).not.toMatch(/prisma|stack/i);
  });
  it("offline message", () => expect(normalizeApiError(0, {}).message).toContain("ইন্টারনেট"));
  it("session expired preserves place message", () => expect(normalizeApiError(401, {}).message).toContain("সাইন ইন"));
});
