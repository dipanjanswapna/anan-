/**
 * Deterministic seed orchestration.
 *
 * Runs the catalogue, demo, and platform-policy seed first, then the digital
 * product-type seed. Both scripts are idempotent where practical and only ever
 * upsert, so re-running them is safe. This file is the single entry point used
 * by `prisma db seed`; the individual seed files remain reusable on their own.
 */

import { main as seed } from "./seed.ts";
import { main as seedDigital } from "./seed-digital.ts";

async function main() {
  await seed();
  await seedDigital();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

