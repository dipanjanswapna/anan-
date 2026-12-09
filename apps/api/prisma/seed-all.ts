/**
 * Deterministic seed orchestration.
 *
 * Runs the catalogue tree, demo and platform-policy seed first, then the demo
 * storefront catalogue (stores, category artwork, approved products) and the
 * digital product-type seed. All scripts are idempotent where practical and
 * only ever upsert, so re-running them is safe. This file is the single entry
 * point used by `prisma db seed`; the individual seeds remain reusable alone.
 */

import { main as seed } from "./seed.ts";
import { seedInitialAdmin } from "./seed-admin.ts";
import { main as seedDigital } from "./seed-digital.ts";
import { seedCatalog } from "./seed-catalog.ts";
import { seedSocial } from "./seed-social.ts";

async function main() {
  await seed();
  await seedCatalog();
  await seedSocial();
  await seedDigital();
  // Founder bootstrap. Skipped unless INITIAL_ADMIN_EMAIL and
  // INITIAL_ADMIN_PASSWORD are set; never resets an existing password.
  await seedInitialAdmin();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

