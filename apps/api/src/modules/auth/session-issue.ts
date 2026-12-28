import { createHash, randomBytes } from "node:crypto";
import type { PrismaService } from "../../database/prisma.service";
import { lockSessionsForRevoke } from "../customers/customer-session";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SHORT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_CUSTOMER_ACTIVE_SESSIONS = 2;

export interface IssueSessionOptions {
  rememberDevice?: boolean;
  /** When set, older active sessions beyond this count are revoked first. */
  maxActiveSessions?: number;
  ipAddress?: string | null;
}

function tokenPair() {
  const rawToken = randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: createHash("sha256").update(rawToken).digest("hex") };
}

/**
 * Create an opaque session row and return its raw token once. Only the SHA-256
 * hash is stored. When `maxActiveSessions` is set, the oldest active sessions
 * beyond the limit are revoked before the new row is written. Real database
 * calls take a per-user transaction advisory lock, so two simultaneous logins
 * cannot both keep the old sessions and exceed the device limit.
 */
export async function issueSession(
  prisma: PrismaService,
  userId: string,
  options: IssueSessionOptions = {},
): Promise<{ sessionToken: string; expiresAt: string }> {
  const now = new Date();
  const ttl = options.rememberDevice === false ? SHORT_SESSION_TTL_MS : SESSION_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttl);
  const maxActive = options.maxActiveSessions;
  const sessions = prisma.customerSession as unknown as {
    findMany?: (args: unknown) => Promise<Array<{ id: string }>>;
    create: (args: unknown) => Promise<unknown>;
  };

  if (maxActive && maxActive > 1 && typeof sessions.findMany === "function") {
    const { rawToken, tokenHash } = tokenPair();
    const run = async (tx: {
      customerSession: {
        findMany: (args: unknown) => Promise<Array<{ id: string }>>;
        updateMany: (args: unknown) => Promise<unknown>;
        create: (args: unknown) => Promise<unknown>;
      };
      $executeRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    }) => {
      if (typeof tx.$executeRaw === "function") {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(42::int, hashtext(${`sessions:${userId}`}))`;
      }
      const active = await tx.customerSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      const keep = active.slice(0, maxActive - 1).map((row) => row.id);
      if (active.length >= maxActive) {
        // Evicted sessions take the same per-session lock a guarded write
        // holds, so eviction cannot commit under an in-flight checkout.
        if (typeof tx.$executeRaw === "function") {
          await lockSessionsForRevoke(
            tx as Parameters<typeof lockSessionsForRevoke>[0],
            active.filter((row) => !keep.includes(row.id)).map((row) => row.id),
          );
        }
        await tx.customerSession.updateMany({
          where: {
            userId,
            revokedAt: null,
            expiresAt: { gt: now },
            ...(keep.length ? { id: { notIn: keep } } : {}),
          },
          data: { revokedAt: now },
        });
      }
      await tx.customerSession.create({
        data: {
          userId,
          tokenHash,
          expiresAt,
          ...(options.ipAddress ? { ipAddress: options.ipAddress } : {}),
        },
      });
    };

    if (typeof prisma.$transaction === "function") {
      // Call through prisma so Prisma keeps its method binding.
      await (prisma.$transaction as unknown as (callback: (tx: unknown) => Promise<unknown>) => Promise<unknown>)(
        async (tx) => run(tx as Parameters<typeof run>[0]),
      );
    } else {
      await run(prisma as unknown as Parameters<typeof run>[0]);
    }
    return { sessionToken: rawToken, expiresAt: expiresAt.toISOString() };
  }

  const { rawToken, tokenHash } = tokenPair();
  await prisma.customerSession.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      ...(options.ipAddress ? { ipAddress: options.ipAddress } : {}),
    },
  });
  return { sessionToken: rawToken, expiresAt: expiresAt.toISOString() };
}
