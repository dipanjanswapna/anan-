import { upsertByDedupeKey } from "./dedupe-upsert";

const p2002 = () => Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

describe("upsertByDedupeKey", () => {
  it("returns the row when the first write succeeds", async () => {
    const write = jest.fn().mockResolvedValue({ dedupeKey: "k1" });
    await expect(upsertByDedupeKey(write)).resolves.toEqual({ dedupeKey: "k1" });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("retries once after a racing P2002 and returns the existing-row result", async () => {
    const write = jest
      .fn()
      .mockRejectedValueOnce(p2002())
      .mockResolvedValueOnce({ dedupeKey: "k1" });
    await expect(upsertByDedupeKey(write)).resolves.toEqual({ dedupeKey: "k1" });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("treats a second P2002 as already-present instead of failing the dispatch", async () => {
    const write = jest.fn().mockRejectedValue(p2002());
    await expect(upsertByDedupeKey(write)).resolves.toBeNull();
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("propagates non-unique errors unchanged", async () => {
    const failure = new Error("connection lost");
    const write = jest.fn().mockRejectedValue(failure);
    await expect(upsertByDedupeKey(write)).rejects.toBe(failure);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
