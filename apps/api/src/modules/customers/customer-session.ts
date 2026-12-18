import type { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { readSmsOtpEnabled } from "../auth/sms-otp-policy";

/** Advisory-lock class for one session row (see lockSessionKey). */
export const SESSION_LOCK_CLASS = 831_709;

/**
 * Take the per-session lock. Every revoke and every guarded write takes it, so
 * a revoke and a write of the same session can never overlap: the second one
 * waits, then sees the first one's committed row.
 */
export async function lockSessionKey(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  sessionId: string,
): Promise<void> {
  // Prisma binds numeric parameters as bigint; PostgreSQL only has the
  // two-argument (integer, integer) overload, so cast the class explicitly.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SESSION_LOCK_CLASS}::int, hashtext(${sessionId}))`;
}

/**
 * Re-check a session inside the transaction that writes, behind its lock.
 *
 * A route checks the session once before it does any work. If the owner signs
 * out (or an Admin revokes the device) between that check and the write, the
 * write would still commit for a revoked session. This closes that window:
 * the revoke path takes the same lock, so either the revoke commits first and
 * this call refuses, or the write finishes before the revoke can land.
 */
export async function lockSessionForWrite(
  tx: Pick<Prisma.TransactionClient, "$executeRaw" | "customerSession">,
  sessionId: string,
): Promise<string> {
  await lockSessionKey(tx, sessionId);
  const session = await tx.customerSession.findFirst({
    where: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { userId: true },
  });
  if (!session) throw new UnauthorizedException("Your session has ended. Please sign in again.");
  return session.userId;
}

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
  const hasPhone = Boolean(user.normalizedPhone ?? user.phone);
  // When SMS OTP is switched off from the admin console, a saved mobile
  // number is enough to order: there is no code channel to verify it with.
  if (!(await readSmsOtpEnabled(prisma as never))) {
    if (hasPhone) return;
    throw new ForbiddenException({
      code: "PHONE_UNVERIFIED",
      message: "Add a mobile number before you place this order.",
      hasPhone: false,
      phone: null,
    });
  }
  throw new ForbiddenException({
    code: "PHONE_UNVERIFIED",
    message: "Verify your mobile number with a one-time code before you place this order.",
    hasPhone,
    phone: user.normalizedPhone ?? user.phone,
  });
}
