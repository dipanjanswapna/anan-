import { presenceLabel, shouldWriteHeartbeat } from "./presence-rules";
describe("shop presence", () => {
  const now = new Date("2027-01-03T10:00:00Z");
  it("active now within 5 minutes, coarse buckets after (privacy)", () => {
    expect(presenceLabel(new Date(now.getTime() - 60_000), now).labelBn).toBe("এখন সক্রিয়");
    expect(presenceLabel(new Date(now.getTime() - 3 * 3600_000), now).labelBn).toBe("আজ সক্রিয় ছিলেন");
    expect(presenceLabel(new Date(now.getTime() - 9 * 86400_000), now).state).toBe("away");
    expect(presenceLabel(null, now).state).toBe("unknown");
  });
  it("vacation overrides presence", () => {
    expect(presenceLabel(now, now, true).state).toBe("vacation");
  });
  it("heartbeat writes throttled to once a minute", () => {
    expect(shouldWriteHeartbeat(null, now)).toBe(true);
    expect(shouldWriteHeartbeat(new Date(now.getTime() - 10_000), now)).toBe(false);
    expect(shouldWriteHeartbeat(new Date(now.getTime() - 61_000), now)).toBe(true);
  });
});
