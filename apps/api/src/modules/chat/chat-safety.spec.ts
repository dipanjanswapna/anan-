import { chatSafetyWarning } from "./chat-safety";
describe("chat safety", () => {
  it("warns on phone sharing", () => expect(chatSafetyWarning("call me 01712345678")?.code).toBe("PHONE_SHARING"));
  it("warns on external payment", () => expect(chatSafetyWarning("bkash number e send korun")?.code).toBe("EXTERNAL_PAYMENT"));
  it("normal message has no warning", () => expect(chatSafetyWarning("আসসালামু আলাইকুম, ডেলিভারি কবে পাবো?")).toBeNull());
});
