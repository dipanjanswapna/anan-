import type { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { readSmsOtpEnabled } from "../auth/sms-otp-policy";
import {
  hasAdminPermission,
  type AdminActor,
  type AdminPermissionName,
} from "../auth/admin-permissions";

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
 * Lock every session a bulk revoke is about to end, in sorted order.
 *
 * A revoke that skips the per-session lock can commit while a guarded write
 * (checkout, cancel, return) is mid-transaction, so the write would still
 * land for a revoked session. Every revoke path must take the same locks,
 * sorted so two bulk revokes cannot deadlock each other.
 */
export async function lockSessionsForRevoke(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  sessionIds: string[],
): Promise<void> {
  for (const sessionId of [...new Set(sessionIds)].sort()) {
    await lockSessionKey(tx, sessionId);
  }
}

/**
 * Revoke every active session matching `where`, behind the per-session locks.
 * Selects the target ids inside the caller's transaction, locks them in
 * sorted order, then writes `revokedAt`. Returns the revoked count.
 */
export async function revokeSessionsLocked(
  tx: Pick<Prisma.TransactionClient, "$executeRaw" | "customerSession">,
  where: Prisma.CustomerSessionWhereInput,
  now: Date = new Date(),
): Promise<number> {
  const targets = await tx.customerSession.findMany({
    where: { ...where, revokedAt: null },
    select: { id: true },
  });
  await lockSessionsForRevoke(tx, targets.map((row) => row.id));
  const result = await tx.customerSession.updateMany({
    where: { ...where, revokedAt: null },
    data: { revokedAt: now },
  });
  return result.count;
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
/** Actor session to re-check inside a delegated money write. */
export type AdminSessionGuard = {
  sessionId: string;
  permissions?: readonly AdminPermissionName[];
};

export type SessionTx = Pick<Prisma.TransactionClient, "$executeRaw" | "customerSession">;

export async function lockSessionForWrite(
  tx: SessionTx,
  sessionId: string,
  options: { role?: string } = {},
): Promise<string> {
  await lockSessionKey(tx, sessionId);
  const session = await tx.customerSession.findFirst({
    where: {
      id: sessionId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      // A deactivated (or role-changed) account must not finish a write that
      // started while it was still eligible.
      user: { isActive: true, ...(options.role ? { role: options.role as never } : {}) },
    },
    select: { userId: true },
  });
  if (!session) throw new UnauthorizedException("Your session has ended. Please sign in again.");
  return session.userId;
}

/**
 * Admin variant: re-check the session AND the permission rows inside the
 * writing transaction. A STAFF account whose permission was removed (or
 * whose session was revoked) after the upfront check is refused here, before
 * the write. With no permissions listed this mirrors an any-admin upfront
 * check (role + active only); it never widens access.
 */
export async function lockAdminSessionForWrite(
  tx: SessionTx,
  sessionId: string,
  ...permissions: AdminPermissionName[]
): Promise<AdminActor & { sessionId: string }> {
  await lockSessionKey(tx, sessionId);
  const session = await tx.customerSession.findFirst({
    where: {
      id: sessionId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
    },
    select: {
      userId: true,
      user: {
        select: {
          id: true,
          role: true,
          isSuperAdmin: true,
          adminPermissions: { select: { permission: true } },
        },
      },
    },
  });
  if (!session?.user) throw new UnauthorizedException("Your session has ended. Please sign in again.");
  const actor: AdminActor & { sessionId: string } = {
    id: session.user.id,
    role: session.user.role,
    isSuperAdmin: session.user.isSuperAdmin,
    permissions: (session.user.adminPermissions ?? []).map((row) => row.permission),
    sessionId,
  };
  for (const permission of permissions) {
    if (!hasAdminPermission(actor, permission)) {
      throw new ForbiddenException(`This action needs the ${permission} permission.`);
    }
  }
  return actor;
}

/**
 * Seller variant: re-check the session and that the seller is still APPROVED
 * inside the writing transaction, so a suspension that lands mid-request
 * stops the write. `requireApproved: false` mirrors routes whose upfront
 * check only needs a seller profile (pre-order settings, where the verified
 * flag — re-read here — drives auto-approval instead).
 */
export async function lockSellerSessionForWrite(
  tx: SessionTx,
  sessionId: string,
  options: { requireApproved?: boolean } = {},
): Promise<{ userId: string; sellerId: string; verified: boolean; status: string }> {
  await lockSessionKey(tx, sessionId);
  const requireApproved = options.requireApproved ?? true;
  const session = await tx.customerSession.findFirst({
    where: {
      id: sessionId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: {
        role: "SELLER",
        isActive: true,
        sellerProfile: { is: requireApproved ? { status: "APPROVED" } : {} },
      },
    },
    select: {
      userId: true,
      user: { select: { sellerProfile: { select: { id: true, status: true, verifiedAt: true } } } },
    },
  });
  const seller = session?.user.sellerProfile;
  if (!session || !seller) {
    throw new UnauthorizedException("An approved seller session is required.");
  }
  return {
    userId: session.userId,
    sellerId: seller.id,
    verified: Boolean(seller.verifiedAt),
    status: seller.status,
  };
}

/**
 * Lock every active session of one user (sorted, own session included) and
 * verify the caller's own session is still live. Credential writes that also
 * revoke the user's other sessions must take the locks in this order:
 * locking only the own session first and the others afterwards could
 * deadlock against a bulk revoke that locks in sorted order.
 */
export async function lockUserSessionsForWrite(
  tx: SessionTx,
  sessionId: string,
  userId: string,
): Promise<void> {
  const rows = await tx.customerSession.findMany({
    where: { userId, revokedAt: null },
    select: { id: true },
  });
  await lockSessionsForRevoke(tx, [sessionId, ...rows.map((row) => row.id)]);
  const session = await tx.customerSession.findFirst({
    where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } },
    select: { id: true },
  });
  if (!session) throw new UnauthorizedException("Your session has ended. Please sign in again.");
}

/**
 * Short re-check transaction for writes whose real side effect is external
 * (a provider call, an email/SMS send) and therefore cannot share the
 * database transaction: lock + re-check + commit immediately before the
 * external step. This narrows the race to the external call itself; the
 * database write that records the outcome still takes the in-transaction
 * guard. Prefer lockSessionForWrite inside the writing transaction wherever
 * the write is a database write.
 */
export async function recheckSessionForWrite(
  prisma: PrismaService,
  sessionId: string,
  options: { role?: string } = {},
): Promise<string> {
  return prisma.$transaction((tx) => lockSessionForWrite(tx, sessionId, options));
}

export async function recheckAdminSessionForWrite(
  prisma: PrismaService,
  sessionId: string,
  ...permissions: AdminPermissionName[]
): Promise<AdminActor & { sessionId: string }> {
  return prisma.$transaction((tx) => lockAdminSessionForWrite(tx, sessionId, ...permissions));
}

/**
 * Resolve the caller of a customer route from its bearer session token.
 *
 * The token is opaque; only its SHA-256 hash is stored, so a leaked database row
 * cannot be replayed as a session. Kept in one place so payment routes and the
 * commerce routes cannot drift apart on expiry or revocation rules.
 */
export async function resolveCustomerSession(
  prisma: PrismaService,
  authorization?: string,
): Promise<{ sessionId: string; userId: string }> {
  const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
  if (!match) throw new UnauthorizedException("A valid customer session is required.");
  const tokenHash = createHash("sha256").update(match[1]).digest("hex");
  const session = await prisma.customerSession.findFirst({
    where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() }, user: { role: "CUSTOMER", isActive: true } },
    select: { id: true, userId: true },
  });
  if (!session) throw new UnauthorizedException("Your session has expired. Please sign in again.");
  await prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
  return { sessionId: session.id, userId: session.userId };
}

export async function resolveCustomerId(prisma: PrismaService, authorization?: string): Promise<string> {
  return (await resolveCustomerSession(prisma, authorization)).userId;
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
