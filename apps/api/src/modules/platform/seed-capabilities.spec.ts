// The seed lives outside src/ (tsconfig rootDir), so it is loaded with
// require instead of an import; ts-jest still compiles it for the test.
// eslint-disable-next-line @typescript-eslint/no-require-imports
type SeedRow = { key: string; status: string; summary: string };
const { CAPABILITY_CORRECTION_ROWS, CAPABILITY_SEED_ROWS, seedCapabilities } =
  require("../../../prisma/seed-capabilities") as {
    CAPABILITY_CORRECTION_ROWS: SeedRow[];
    CAPABILITY_SEED_ROWS: SeedRow[];
    seedCapabilities: (prisma: unknown) => Promise<string[]>;
  };

/**
 * Wallet/payout rows stay append-only (`update: {}`), while the social
 * correction rows overwrite an existing stale row — that is the point:
 * the old `social.one_media` summary claimed one media item per post,
 * but compose allows up to 10 photos or one video.
 */
describe("capability seed", () => {
  it("keeps wallet/payout append-only and corrects the social rows", async () => {
    const upsert = jest.fn(async () => ({}));
    const seeded = await seedCapabilities({ platformCapability: { upsert } } as never);

    expect(seeded).toEqual([
      ...CAPABILITY_SEED_ROWS.map((row) => row.key),
      ...CAPABILITY_CORRECTION_ROWS.map((row) => row.key),
    ]);

    const byKey = new Map(
      (upsert.mock.calls as unknown as Array<[{ where: { key: string }; update: unknown; create: unknown }]>).map(
        ([args]) => [args.where.key, args],
      ),
    );
    expect(byKey.get("customer.wallet_spend")?.update).toEqual({});
    expect(byKey.get("seller.payout_disbursement")?.update).toEqual({});

    const media = byKey.get("social.one_media");
    expect(media?.update).toMatchObject({
      label: "Social post media",
      status: "PARTIAL",
      summary: expect.stringMatching(/up to 10 photos, or one video/),
    });
    expect(media?.create).toMatchObject({ key: "social.one_media", status: "PARTIAL" });

    const commerce = byKey.get("social.commerce");
    expect(commerce?.update).toMatchObject({
      status: "PARTIAL",
      summary: expect.stringMatching(/tags at least one approved ANAN product/),
    });
  });

  it("never seeds a social row as LIVE", () => {
    for (const row of CAPABILITY_CORRECTION_ROWS) {
      expect(row.status).not.toBe("LIVE");
      expect(row.summary).not.toMatch(/one media/i);
    }
  });
});
