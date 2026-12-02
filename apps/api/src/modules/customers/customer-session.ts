import type { PrismaService } from "../../database/prisma.service";
import { createHash } from "node:crypto";
import { UnauthorizedException } from "@nestjs/common";

/**
 * Resolve the caller of a customer route from its bearer session token.
 *
 * The token is opaque; only its SHA-256 hash is stored, so a leaked database row
 * cannot be replayed as a session. Kept in one place so payment routes and the
 * commerce routes cannot drift apart on expiry or revocation rules.
 */
export async function resolveCustomerId(prisma: PrismaService, authorization?: string): Promise<string> {
  const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
  if (!match) throw new UnauthorizedException("A valid customer session is required.");
  const tokenHash = createHash("sha256").update(match[1]).digest("hex");
  const session = await prisma.customerSession.findFirst({
    where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { role: "CUSTOMER", isActive: true } },
    select: { id: true, userId: true },
  });
  if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
  await prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
  return session.userId;
}
