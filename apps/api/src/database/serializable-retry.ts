import { Prisma } from "@prisma/client";
import { PrismaService } from "./prisma.service";

const MAX_SERIALIZABLE_ATTEMPTS = 3;
const RETRYABLE_PRISMA_CODES = new Set(["P2034"]);

/**
 * Runs a database unit of work at SERIALIZABLE isolation and retries only
 * Prisma's documented write-conflict/deadlock error. The callback must keep
 * external side effects (email, SMS, object storage) outside the transaction.
 */
export async function withSerializableRetry<T>(
  prisma: PrismaService,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= MAX_SERIALIZABLE_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code: unknown }).code)
          : "";
      if (!RETRYABLE_PRISMA_CODES.has(code) || attempt === MAX_SERIALIZABLE_ATTEMPTS) {
        throw error;
      }
      // Small bounded backoff reduces repeated collisions without holding a
      // transaction open; each retry starts a brand-new transaction.
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
  throw new Error("Serializable transaction retry loop exited unexpectedly.");
}
