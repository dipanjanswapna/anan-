import type { PrismaService } from "../../database/prisma.service";
import { createHash } from "node:crypto";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";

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

/**
 * A verified mobile number is required before any payable order exists.
 *
 * This runs on the server at the final purchase boundary, so a client cannot
 * skip it by hiding a button or by sending `phoneVerified: true`. The body
 * carries a stable `code` so the checkout screen can open the verification
 * step and then retry the same checkout.
 */
export async function assertPhoneVerified(prisma: PrismaService, userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true, normalizedPhone: true, phoneVerifiedAt: true } });
  if (!user) throw new UnauthorizedException("Your session has expired. Please sign in again.");
  if (user.phoneVerifiedAt) return;
  throw new ForbiddenException({
    code: "PHONE_UNVERIFIED",
    message: "Verify your mobile number with a one-time code before you place this order.",
    hasPhone: Boolean(user.normalizedPhone ?? user.phone),
    phone: user.normalizedPhone ?? user.phone,
  });
}
