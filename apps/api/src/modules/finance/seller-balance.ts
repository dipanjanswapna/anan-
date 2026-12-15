import { PaymentMethod, Prisma, SellerLedgerKind } from "@prisma/client";

/**
 * Seller money balance guards.
 *
 * A seller balance moves through several different requests: a refund posts a
 * negative ledger entry, a payout request sweeps the available entries and a
 * payout settle marks them paid. Each one runs in its own transaction, so two
 * of them can read the balance before either writes. A refund that lands in
 * that window is never claimed by the payout, and the payout keeps the
 * pre-refund amount — the seller gets paid money the buyer already got back.
 *
 * Every one of those writers takes the same seller-scoped advisory lock
 * first, so they run one after the other on the same seller. A transaction
 * scoped lock releases itself on COMMIT/ROLLBACK, so a crashed request cannot
 * leave a seller blocked.
 */
const SELLER_BALANCE_LOCK_CLASS = 831_707;

type LockClient = Pick<Prisma.TransactionClient, "$executeRaw">;

export async function lockSellerBalance(tx: LockClient, sellerId: string): Promise<void> {
  // Two-int advisory-lock form: a fixed class plus a stable 32-bit hash of the
  // seller id. hashtext() is deterministic for the same input, so every writer
  // for one seller waits on the same key.
  // Prisma binds numeric parameters as bigint; PostgreSQL only has the
  // two-argument (integer, integer) overload, so cast the class explicitly.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SELLER_BALANCE_LOCK_CLASS}::int, hashtext(${sellerId}))`;
}

/**
 * Ledger rows a seller payout may pay.
 *
 * Cash-on-delivery earnings (the SALE and COMMISSION rows of a COD order) are
 * paid by the COD settlement path once the courier remits the cash, so a
 * payout must never pay them a second time. REFUND and ADJUSTMENT rows always
 * count: a refund debited after a COD payout is an amount the seller owes
 * back, and it has to reduce whatever the seller is still owed.
 */
export const payoutEligibleEntryWhere = {
  OR: [
    { kind: { in: [SellerLedgerKind.REFUND, SellerLedgerKind.ADJUSTMENT] } },
    { sellerOrderId: null },
    { sellerOrder: { is: { order: { is: { paymentMethod: { not: PaymentMethod.CASH_ON_DELIVERY } } } } } },
  ],
} satisfies Prisma.SellerLedgerEntryWhereInput;

/**
 * Paisa the seller can still be paid right now: the entries this payout holds
 * plus every unassigned entry that has passed its settlement hold. A refund or
 * reversal debit that posted after the sweep sits in the unassigned part, so
 * it lowers the coverage and a stale payout can no longer settle.
 */
export async function payoutCoveragePaisa(
  tx: Pick<Prisma.TransactionClient, "sellerLedgerEntry">,
  sellerId: string,
  payoutId: string,
  now: Date,
): Promise<bigint> {
  const rows = await tx.sellerLedgerEntry.aggregate({
    where: {
      sellerId,
      OR: [{ payoutId }, { payoutId: null, availableAt: { lte: now } }],
    },
    _sum: { amountPaisa: true },
  });
  return rows._sum.amountPaisa ?? 0n;
}
