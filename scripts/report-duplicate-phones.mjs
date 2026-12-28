#!/usr/bin/env node
/**
 * Item 7 — duplicate-phone report (operator-reviewed, never auto-merge).
 *
 * Old rows can hold two accounts for the same mobile number: one stored as
 * local `017...`, another as E.164 `+88017...`, both pointing at the same
 * `normalizedPhone`. Merging accounts automatically would move orders,
 * wallet and sessions between people without proof they are the same person,
 * so this script only REPORTS the groups. An operator reviews each group and
 * merges by hand (keep one account, re-point its rows, close the other).
 *
 * Usage (from the repo root, with DATABASE_URL set):
 *   node scripts/report-duplicate-phones.mjs
 *
 * Exit code 0 when no duplicate groups exist, 1 when groups are found, so CI
 * can gate a migration run on a clean report. The script is read-only.
 */
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(
    [
      "Duplicate-phone + legacy unverified-account report (KI-008). Read-only.",
      "",
      "Usage: DATABASE_URL=<...> node scripts/report-duplicate-phones.mjs",
      "",
      "Reports duplicate canonical-phone groups for manual operator review",
      "(never auto-merges) and counts legacy accounts with a phone but no",
      "phoneVerifiedAt, which must re-verify via OTP before buying.",
      "Exit 0: no duplicate groups. Exit 1: groups found. Exit 2: failure.",
    ].join("\n"),
  );
  process.exit(0);
}

import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

// The Prisma client lives in apps/api/node_modules; resolve it from there so
// the script runs from the repo root without a root-level install.
const require = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "api", "package.json"));
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function normalize(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (/^01[3-9]\d{8}$/.test(digits)) return `+880${digits.slice(1)}`;
  if (/^8801[3-9]\d{8}$/.test(digits)) return `+${digits}`;
  return null;
}

async function main() {
  const users = await prisma.user.findMany({
    where: { OR: [{ phone: { not: null } }, { normalizedPhone: { not: null } }] },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      normalizedPhone: true,
      role: true,
      isActive: true,
      phoneVerifiedAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const groups = new Map();
  const nonCanonical = [];
  for (const user of users) {
    const canonical = normalize(user.normalizedPhone ?? user.phone);
    if (!canonical) continue;
    if (user.phone && user.phone !== canonical) nonCanonical.push(user.id);
    const key = canonical;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(user);
  }

  const duplicates = [...groups.entries()].filter(([, members]) => members.length > 1);

  // KI-008: legacy accounts with a phone but no phoneVerifiedAt hit
  // 403 PHONE_UNVERIFIED at checkout until they pass one OTP. Count them so
  // support can size the re-verification workload before a migration.
  const unverified = users.filter((user) => user.phone && !user.phoneVerifiedAt);
  console.log(`Accounts with a phone: ${users.length}`);
  console.log(
    `Legacy unverified accounts (phone set, phoneVerifiedAt null; must re-verify before buying): ${unverified.length}`,
  );
  console.log(`Stored phone not in canonical E.164 form: ${nonCanonical.length} account(s)`);
  console.log(`Duplicate phone groups (same canonical number on 2+ accounts): ${duplicates.length}`);
  for (const [canonical, members] of duplicates) {
    console.log(`\n${canonical}`);
    for (const member of members) {
      console.log(
        `  - ${member.id} role=${member.role} active=${member.isActive} phone=${member.phone ?? "null"} ` +
          `normalized=${member.normalizedPhone ?? "null"} phoneVerifiedAt=${member.phoneVerifiedAt ? "set" : "null"} ` +
          `email=${member.email ?? "null"} createdAt=${member.createdAt.toISOString()}`,
      );
    }
  }
  if (duplicates.length === 0) console.log("\nNo duplicate phone groups. Nothing to merge.");
  else console.log("\nReview each group by hand. Do not auto-merge: orders and wallet move with the account id.");

  await prisma.$disconnect();
  process.exitCode = duplicates.length > 0 ? 1 : 0;
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(2);
});
