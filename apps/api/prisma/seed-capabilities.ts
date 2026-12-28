import { PrismaClient } from "@prisma/client";

/**
 * Append-only capability-registry seed (batch 4).
 *
 * Wallet and payout copy used to be hardcoded in the web app because no
 * registry rows existed for them. These rows give the surfaces a registry
 * value to read (`customer.wallet_spend`, `seller.payout_disbursement`)
 * while staying honest about what is not built:
 *
 * - Wallet: the balance records refund/goodwill credit only. Top-up and
 *   pay-from-wallet are not built (KI-011/KI-056), so the status is PARTIAL
 *   (a foundation exists; the spendable part is missing), never LIVE.
 * - Payout: sellers can request a payout, but disbursement is manual — an
 *   administrator transfers outside ANAN and records the reference
 *   (KI-038). PARTIAL for the same reason.
 *
 * Idempotent and append-only for the wallet/payout rows: `update: {}`
 * means re-running never overwrites an Admin console edit.
 *
 * Correction rows (batch 5): `social.one_media` was seeded earlier with
 * copy claiming one media item per post, but the create UI and the
 * compose endpoint both allow a carousel of up to 10 photos or one video,
 * so the registry row was factually stale. `social.commerce` is corrected
 * alongside it because the create page now reads it. These two rows are
 * upserted with an update payload so re-running the seed repairs an
 * existing stale row instead of preserving it; the trade-off is that a
 * re-seed also reverts a later Admin edit to these two keys, so edit them
 * in code here, not only in the console.
 *
 * Run with: pnpm --filter @anan/api exec tsx prisma/seed-capabilities.ts
 * (also add it to the `prisma:seed` chain in apps/api/package.json).
 */

export const CAPABILITY_SEED_ROWS = [
  {
    key: "customer.wallet_spend",
    area: "customer",
    label: "Customer wallet",
    status: "PARTIAL" as const,
    summary:
      "Wallet top-ups are not enabled, and this balance cannot be spent at checkout yet. It records refund and goodwill credit only.",
    detail:
      "Wallet top-up and pay-from-wallet are not built; the balance is refund/goodwill credit only.",
    sortOrder: 10,
  },
  {
    key: "seller.payout_disbursement",
    area: "seller",
    label: "Seller payout disbursement",
    status: "PARTIAL" as const,
    summary:
      "ANAN does not send money automatically. An administrator makes the transfer outside ANAN and records the external transfer reference here.",
    detail:
      "Payout disbursement is manual: no automatic transfer exists; the external reference is recorded by an administrator.",
    sortOrder: 20,
  },
];

export const CAPABILITY_CORRECTION_ROWS = [
  {
    key: "social.one_media",
    area: "social",
    label: "Social post media",
    status: "PARTIAL" as const,
    summary:
      "A post can hold a carousel of up to 10 photos, or one video. Posts are reviewed by ANAN moderation before publishing.",
    detail:
      "Compose accepts up to ten images or a single video per post; media storage durability is still partial, so this is not marked LIVE.",
    sortOrder: 30,
  },
  {
    key: "social.commerce",
    area: "social",
    label: "Shoppable social posts",
    status: "PARTIAL" as const,
    summary:
      "Every post and reel tags at least one approved ANAN product, so shoppers can open that product from the post. A purchase from a tagged product is recorded against the post, but creators do not earn money from it yet.",
    detail:
      "Product tagging is required for posts and reels and optional for stories. Sale attribution is recorded at checkout (KI-042); creator commission is switched off and no creator payout exists, so this is not marked LIVE.",
    sortOrder: 40,
  },
];

type CapabilityRow = (typeof CAPABILITY_SEED_ROWS)[number] | (typeof CAPABILITY_CORRECTION_ROWS)[number];

type CapabilitySeeder = {
  platformCapability: {
    upsert: (args: {
      where: { key: string };
      update: Record<string, never> | Omit<CapabilityRow, "key">;
      create: CapabilityRow;
    }) => Promise<unknown>;
  };
};

export async function seedCapabilities(prisma: CapabilitySeeder): Promise<string[]> {
  const seeded: string[] = [];
  for (const row of CAPABILITY_SEED_ROWS) {
    await prisma.platformCapability.upsert({
      where: { key: row.key },
      update: {},
      create: row,
    });
    seeded.push(row.key);
  }
  for (const row of CAPABILITY_CORRECTION_ROWS) {
    const { key, ...fields } = row;
    await prisma.platformCapability.upsert({
      where: { key },
      update: fields,
      create: row,
    });
    seeded.push(key);
  }
  return seeded;
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const seeded = await seedCapabilities(prisma);
    console.log(`Capability rows present (append-only + social corrections): ${seeded.join(", ")}`);
  } finally {
    await prisma.$disconnect();
  }
}

// Only run when executed directly, so importing the rows in tests or other
// seeds never writes to a database.
if (process.argv[1] && /seed-capabilities\.(ts|js)$/.test(process.argv[1])) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
