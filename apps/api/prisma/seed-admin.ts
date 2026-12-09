import "reflect-metadata";
import { PrismaClient } from "@prisma/client";
import type { ConfigService } from "@nestjs/config";
import { AdminProvisioningService } from "../src/modules/auth/admin-provisioning.service";

/**
 * Founder bootstrap. Reads INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD from the
 * environment and creates the first super admin. Idempotent: a second run with
 * the same email changes nothing, and the password is never reset.
 *
 * In production the run also needs ALLOW_INITIAL_ADMIN_SEED=true.
 * Without both variables the step is skipped and the rest of the seed runs.
 */
export async function seedInitialAdmin(prisma: PrismaClient = new PrismaClient()): Promise<void> {
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim();
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("Skipped initial admin: set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD to create the founder admin.");
    return;
  }
  const ownsClient = !process.argv.includes("--reuse-client");
  const config = { get: (key: string) => process.env[key] } as unknown as ConfigService;
  const service = new AdminProvisioningService(prisma, config);
  try {
    const result = await service.provisionInitialAdmin({
      email,
      password,
      name: process.env.INITIAL_ADMIN_NAME?.trim() || undefined,
    });
    console.log(result.message);
  } finally {
    if (ownsClient) await prisma.$disconnect();
  }
}

// Allow `tsx prisma/seed-admin.ts` as a standalone command.
if (require.main === module) {
  seedInitialAdmin().catch((error: unknown) => {
    console.error(`Initial admin seed failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
