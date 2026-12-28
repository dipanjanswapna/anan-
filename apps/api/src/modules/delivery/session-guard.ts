import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../../database/prisma.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import {
  lockAdminSessionForWrite,
  lockSellerSessionForWrite,
  recheckAdminSessionForWrite,
} from "../customers/customer-session";

/**
 * Session-revocation guards for delivery writes (KI-116, batch 4).
 *
 * Every admin delivery route's upfront check is PLATFORM_MANAGE
 * (`DeliveryService.staffContext` and the per-courier controllers), and every
 * seller delivery route's upfront check is an APPROVED seller profile
 * (`DeliveryService.sellerContext`). These helpers re-check exactly that —
 * never wider — inside the transaction that writes, so a session revoked (or
 * a permission removed, or a seller suspended) after the upfront check is
 * refused before the write lands. External provider calls use the recheck
 * variants immediately before the call and guard the outcome write with the
 * transaction variants.
 */

/** Admin actor threaded from the upfront PLATFORM_MANAGE check. */
export type AdminWriteActor = { userId: string; sessionId: string };

/** Seller actor threaded from the upfront approved-seller check. */
export type SellerWriteActor = { id: string; sessionId: string };

export async function adminWriteTx<T>(
  prisma: PrismaService,
  actor: AdminWriteActor,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    return write(tx);
  });
}

export async function sellerWriteTx<T>(
  prisma: PrismaService,
  sessionId: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockSellerSessionForWrite(tx, sessionId);
    return write(tx);
  });
}

/** Re-check immediately before an external provider call (admin actor). */
export async function recheckAdminWrite(prisma: PrismaService, actor: AdminWriteActor): Promise<void> {
  await recheckAdminSessionForWrite(prisma, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
}

/** Re-check immediately before an external provider call (seller actor). */
export async function recheckSellerWrite(prisma: PrismaService, sessionId: string): Promise<void> {
  await prisma.$transaction((tx) => lockSellerSessionForWrite(tx, sessionId));
}

/**
 * Guarded best-effort log write (courier health rows, pickup audit rows).
 * The log must never fail the action it describes, so a storage error is
 * handed to `onError` and swallowed — but a revoked session is not a storage
 * error: it propagates, so no log row is written for a dead session either.
 */
export async function guardedLogWrite(
  run: () => Promise<unknown>,
  onError: (error: unknown) => void,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof UnauthorizedException || error instanceof ForbiddenException) throw error;
    onError(error);
  }
}
