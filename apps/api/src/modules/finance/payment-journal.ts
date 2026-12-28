import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { lockAdminSessionForWrite, type AdminSessionGuard } from "../customers/customer-session";

/**
 * The payment proof journal. Every order money movement is posted here once,
 * inside the same database transaction as the money itself. Rows are append
 * only: a retry is a no-op through the unique `entryKey`, and a later change
 * (a refund, a corrected courier cost) adds rows instead of editing them.
 *
 * Accounts:
 * - CUSTOMER pays the platform.
 * - PLATFORM moves money to the seller and the courier.
 * - SELLER returns its share on a refund.
 * - COURIER receives its own charge.
 * - EARNINGS is what ANAN keeps. Commission lands only here.
 */
export type PaymentAccount = "CUSTOMER" | "PLATFORM" | "SELLER" | "COURIER" | "EARNINGS";

export type JournalEntry = {
  entryKey: string;
  orderId: string | null;
  sellerOrderId: string;
  kind: string;
  fromAccount: PaymentAccount;
  toAccount: PaymentAccount;
  amountPaisa: bigint;
  description: string;
};

type Client = Prisma.TransactionClient | PrismaService;

export type OrderProof = {
  sellerOrderId: string;
  orderId: string;
  posted: boolean;
  customerPaidPaisa: string;
  sellerPayoutPaisa: string;
  courierCostPaisa: string;
  courierCostKnown: boolean;
  ananEarnedPaisa: string;
  refundedPaisa: string;
  /** Commission ANAN handed back with refunds (journal COMMISSION_REVERSED rows). */
  commissionReversedPaisa: string;
  /** The frozen rows still obey total in = total out. */
  balanced: boolean;
  /** A current order, shipment or ledger figure no longer matches the frozen proof. */
  drifted: boolean;
  /** What the current order, shipment and ledger say, next to the frozen rows. */
  expected: {
    customerPaidPaisa: string;
    sellerPayoutPaisa: string;
    courierCostPaisa: string;
    refundedPaisa: string;
    commissionReversedPaisa: string;
  };
};

/** Post rows. Idempotent: an existing `entryKey` is skipped, never updated. */
export async function postJournal(client: Client, entries: JournalEntry[]): Promise<number> {
  const rows = entries.filter((entry) => entry.amountPaisa >= 0n);
  if (!rows.length) return 0;
  const result = await client.paymentJournalEntry.createMany({ data: rows, skipDuplicates: true });
  return result.count;
}

export type DeliverySource = {
  orderId: string;
  /** Net item value the seller earns on (line totals minus line discounts). */
  subtotalPaisa: bigint;
  /** The delivery fee the customer actually paid for this seller order. */
  customerDeliveryPaisa: bigint;
  /** Platform-funded item discount added back (commission base − subtotal). */
  platformFundedDiscountPaisa?: bigint;
  /** Platform-paid part of the waived delivery fee (NOT yet in customerDelivery). */
  platformSubsidyPaisa: bigint;
  sellerPayoutPaisa: bigint;
  courierCostPaisa: bigint | null;
};

/**
 * One money rule for every screen (customer receipt, seller ledger, money
 * split, payment proof):
 *
 *   customer paid = seller subtotal + platform-funded discount
 *                 + delivery fee the customer paid
 *
 * `customerDeliveryPaisa` is already the FINAL fee (base fee minus the waived
 * subsidy of both sides), and the seller side of that subsidy is debited
 * from the seller ledger on reversal, so no subsidy is subtracted here.
 * Subtracting any part of it again understates what the customer really
 * paid, which made perfectly good orders look drifted.
 *
 * For proof posted before the platform-funded share was added to the
 * commission base (orders delivered before that snapshot existed) the
 * funded share is still counted, either from the seller order snapshot or
 * from the gap between the SALE row and the subtotal.
 */
export function customerPaidForSellerOrder(input: {
  subtotalPaisa: bigint;
  platformFundedDiscountPaisa?: bigint | null;
  salePaisa?: bigint | null;
  customerDeliveryPaisa: bigint;
  /**
   * The delivery fee stored on the shipment, or null when no shipment charge
   * was frozen there (legacy shipments). Only proof posted before the money
   * rule changed left a customer total that already subtracted the platform
   * subsidy, so the caller may pass it for the drift comparison.
   */
  legacyPostedCustomerPaisa?: bigint | null;
  platformSubsidyPaisa?: bigint | null;
}): bigint {
  const funded = input.platformFundedDiscountPaisa ?? 0n;
  const derived = input.salePaisa != null && input.salePaisa > input.subtotalPaisa
    ? input.salePaisa - input.subtotalPaisa
    : 0n;
  const share = funded > derived ? funded : derived;
  return input.subtotalPaisa + share + input.customerDeliveryPaisa;
}

/**
 * What `readProofs` expects the frozen CUSTOMER_PAYMENT row to say.
 *
 * New proof uses `customerPaidForSellerOrder`. Proof posted by the older
 * formula subtracted the platform subsidy twice (the customer delivery
 * charge was already the final fee), so it sits exactly one platform
 * subsidy below the new rule. Accepting that legacy figure keeps an old,
 * internally-balanced and fully-refunded order from showing as drifted
 * forever; the frozen row itself is never edited.
 */
export function expectedCustomerPaid(input: {
  subtotalPaisa: bigint;
  platformFundedDiscountPaisa?: bigint | null;
  salePaisa?: bigint | null;
  customerDeliveryPaisa: bigint;
  platformSubsidyPaisa?: bigint | null;
  postedCustomerPaisa?: bigint | null;
}): bigint {
  const current = customerPaidForSellerOrder(input);
  const subsidy = input.platformSubsidyPaisa ?? 0n;
  const funded = input.platformFundedDiscountPaisa ?? 0n;
  const derived = input.salePaisa != null && input.salePaisa > input.subtotalPaisa ? input.salePaisa - input.subtotalPaisa : 0n;
  const share = funded > derived ? funded : derived;
  const legacy = subsidy > 0n ? input.subtotalPaisa + share + input.customerDeliveryPaisa - subsidy : current;
  return input.postedCustomerPaisa != null && input.postedCustomerPaisa === legacy ? legacy : current;
}

/**
 * Freeze the delivery split. Reads the seller ledger rows (SALE, COMMISSION)
 * that were just posted, so the proof and the seller statement use one snapshot.
 */
export async function postDeliveryProof(client: Client, sellerOrderId: string): Promise<boolean> {
  const order = await client.sellerOrder.findUnique({
    where: { id: sellerOrderId },
    select: {
      id: true,
      orderId: true,
      subtotalPaisa: true,
      platformFundedDiscountPaisa: true,
      deliveryFeePaisa: true,
      status: true,
      shipment: { select: { customerDeliveryChargePaisa: true, actualCourierChargePaisa: true } },
      deliverySubsidies: { select: { platformSharePaisa: true } },
    },
  });
  if (!order || order.status !== "DELIVERED") return false;
  const ledger = await client.sellerLedgerEntry.findMany({
    where: { sellerOrderId, kind: { in: ["SALE", "COMMISSION"] } },
    select: { kind: true, amountPaisa: true },
  });
  const sale = ledger.find((row) => row.kind === "SALE");
  if (!sale) return false;
  const commissionRow = ledger.find((row) => row.kind === "COMMISSION");
  const commission = commissionRow && commissionRow.amountPaisa < 0n ? -commissionRow.amountPaisa : 0n;

  const source: DeliverySource = {
    orderId: order.orderId,
    subtotalPaisa: order.subtotalPaisa,
    platformFundedDiscountPaisa: order.platformFundedDiscountPaisa ?? 0n,
    customerDeliveryPaisa: order.shipment?.customerDeliveryChargePaisa ?? order.deliveryFeePaisa,
    platformSubsidyPaisa: order.deliverySubsidies.reduce((sum, item) => sum + item.platformSharePaisa, 0n),
    sellerPayoutPaisa: sale.amountPaisa - commission,
    courierCostPaisa: order.shipment?.actualCourierChargePaisa ?? null,
  };
  await postJournal(client, deliveryEntries(sellerOrderId, source));
  return true;
}

/**
 * Build the balanced rows for one delivery:
 * customer → platform = what the buyer pays for this seller order,
 * platform → seller = payout, platform → courier = courier charge,
 * platform → earnings = what ANAN keeps.
 */
export function deliveryEntries(sellerOrderId: string, source: DeliverySource): JournalEntry[] {
  const customerFunded = customerPaidForSellerOrder({
    subtotalPaisa: source.subtotalPaisa,
    platformFundedDiscountPaisa: source.platformFundedDiscountPaisa ?? 0n,
    // A caller that only knows SALE - commission can still be exact: the
    // default derivation `salePaisa` is intentionally not passed from tests
    // that predate the snapshot, and they set platformFundedDiscountPaisa: 0n.
    customerDeliveryPaisa: source.customerDeliveryPaisa,
  });
  const courier = source.courierCostPaisa;
  const retained = customerFunded - source.sellerPayoutPaisa - (courier ?? 0n);
  const orderId = source.orderId;
  const key = (suffix: string) => `delivery:${sellerOrderId}:${suffix}`;
  const entries: JournalEntry[] = [
    {
      entryKey: key("customer"),
      orderId,
      sellerOrderId,
      kind: "CUSTOMER_PAYMENT",
      fromAccount: "CUSTOMER",
      toAccount: "PLATFORM",
      amountPaisa: customerFunded,
      description: `Customer payment for this seller order (items ${source.subtotalPaisa.toString()} + platform-funded discount ${(source.platformFundedDiscountPaisa ?? 0n).toString()} + delivery ${source.customerDeliveryPaisa.toString()}).`,
    },
    {
      entryKey: key("seller"),
      orderId,
      sellerOrderId,
      kind: "SELLER_PAYOUT",
      fromAccount: "PLATFORM",
      toAccount: "SELLER",
      amountPaisa: source.sellerPayoutPaisa,
      description: "Seller share after commission, frozen at delivery.",
    },
  ];
  if (courier !== null) {
    entries.push({
      entryKey: key("courier"),
      orderId,
      sellerOrderId,
      kind: "COURIER_COST",
      fromAccount: "PLATFORM",
      toAccount: "COURIER",
      amountPaisa: courier,
      description: "Courier charge, frozen at delivery.",
    });
  }
  if (retained > 0n) {
    entries.push({
      entryKey: key("earnings"),
      orderId,
      sellerOrderId,
      kind: "PLATFORM_EARNING",
      fromAccount: "PLATFORM",
      toAccount: "EARNINGS",
      amountPaisa: retained,
      description: "ANAN keeps the rest: commission plus delivery fee minus costs.",
    });
  }
  return entries;
}

/** Refund proof: platform pays the customer back; seller and earnings return their part. */
export function refundEntries(input: {
  sellerOrderId: string;
  orderId: string | null;
  reference: string;
  refundPaisa: bigint;
  sellerDebitPaisa: bigint;
  commissionReversedPaisa: bigint;
}): JournalEntry[] {
  const key = (suffix: string) => `refund:${input.sellerOrderId}:${input.reference}:${suffix}`;
  const entries: JournalEntry[] = [
    {
      entryKey: key("customer"),
      orderId: input.orderId,
      sellerOrderId: input.sellerOrderId,
      kind: "REFUND_TO_CUSTOMER",
      fromAccount: "PLATFORM",
      toAccount: "CUSTOMER",
      amountPaisa: input.refundPaisa,
      description: `Refund to customer (${input.reference}).`,
    },
    {
      entryKey: key("seller"),
      orderId: input.orderId,
      sellerOrderId: input.sellerOrderId,
      kind: "REFUND_FROM_SELLER",
      fromAccount: "SELLER",
      toAccount: "PLATFORM",
      amountPaisa: input.sellerDebitPaisa,
      description: `Seller share returned for refund ${input.reference}.`,
    },
  ];
  if (input.commissionReversedPaisa > 0n) {
    entries.push({
      entryKey: key("commission"),
      orderId: input.orderId,
      sellerOrderId: input.sellerOrderId,
      kind: "COMMISSION_REVERSED",
      fromAccount: "EARNINGS",
      toAccount: "PLATFORM",
      amountPaisa: input.commissionReversedPaisa,
      description: `Commission returned with refund ${input.reference}.`,
    });
  }
  return entries;
}

/** A courier charge typed or corrected after delivery adds the missing rows. */
export async function postCourierCostLate(client: Client, sellerOrderId: string): Promise<boolean> {
  const shipment = await client.courierShipment.findUnique({
    where: { sellerOrderId },
    select: { actualCourierChargePaisa: true, sellerOrder: { select: { orderId: true } } },
  });
  const cost = shipment?.actualCourierChargePaisa;
  if (!cost || cost <= 0n) return false;
  // Delivery somoy jodi courier row post hoye thake, late row ar lagbe na.
  // Duto courier row post hole journal courier payable double hobe ar proof
  // drift korbe, tai dujoner je kono ekta thaklei tham.
  const existing = await client.paymentJournalEntry.findFirst({
    where: { sellerOrderId, toAccount: "COURIER" },
    select: { id: true },
  });
  if (existing) return false;
  await postJournal(client, [
    {
      entryKey: `courier:${sellerOrderId}`,
      orderId: shipment.sellerOrder.orderId,
      sellerOrderId,
      kind: "COURIER_COST_LATE",
      fromAccount: "PLATFORM",
      toAccount: "COURIER",
      amountPaisa: cost,
      description: "Courier charge added after delivery.",
    },
    {
      entryKey: `courier:${sellerOrderId}:earnings`,
      orderId: shipment.sellerOrder.orderId,
      sellerOrderId,
      kind: "PLATFORM_EARNING_CORRECTION",
      fromAccount: "EARNINGS",
      toAccount: "PLATFORM",
      amountPaisa: cost,
      description: "ANAN earnings reduced by the courier charge.",
    },
  ]);
  return true;
}

type ProofRow = { sellerOrderId: string | null; kind?: string; fromAccount: string; toAccount: string; amountPaisa: bigint };

/**
 * Read the frozen proof for these seller orders and compare it with what the
 * order, shipment and seller ledger say right now. `drifted` means one source
 * moved after the proof was frozen; `balanced` means the posted rows still
 * obey total in = total out.
 */
export async function readProofs(
  client: PrismaService,
  sellerOrderIds: string[],
): Promise<Map<string, OrderProof>> {
  const result = new Map<string, OrderProof>();
  if (!sellerOrderIds.length) return result;

  const [rows, orders] = await Promise.all([
    client.paymentJournalEntry.findMany({
      where: { sellerOrderId: { in: sellerOrderIds } },
            select: { sellerOrderId: true, kind: true, fromAccount: true, toAccount: true, amountPaisa: true },
    }) as Promise<ProofRow[]>,
    client.sellerOrder.findMany({
      where: { id: { in: sellerOrderIds } },
      select: {
        id: true,
        orderId: true,
        subtotalPaisa: true,
        platformFundedDiscountPaisa: true,
        deliveryFeePaisa: true,
        shipment: { select: { customerDeliveryChargePaisa: true, actualCourierChargePaisa: true } },
                deliverySubsidies: { select: { platformSharePaisa: true } },
        ledgerEntries: { where: { kind: { in: ["SALE", "COMMISSION", "REFUND"] } }, select: { kind: true, amountPaisa: true } },
      },
    }),
  ]);

  const byOrder = new Map<string, ProofRow[]>();
  for (const row of rows) {
    if (!row.sellerOrderId) continue;
    const list = byOrder.get(row.sellerOrderId) ?? [];
    list.push(row);
    byOrder.set(row.sellerOrderId, list);
  }

  for (const order of orders) {
    const proofRows = byOrder.get(order.id) ?? [];
    const sum = (from: string, to: string) => proofRows
      .filter((row) => row.fromAccount === from && row.toAccount === to)
      .reduce((total, row) => total + row.amountPaisa, 0n);

    const customerPaid = sum("CUSTOMER", "PLATFORM");
    const sellerPayout = sum("PLATFORM", "SELLER");
    const courierCost = sum("PLATFORM", "COURIER");
    const earningsIn = sum("PLATFORM", "EARNINGS");
    const earningsOut = sum("EARNINGS", "PLATFORM");
    const refunded = sum("PLATFORM", "CUSTOMER");
    const sellerReturned = sum("SELLER", "PLATFORM");
    // Journal COMMISSION_REVERSED rows are EARNINGS→PLATFORM; the same
    // outflow also carries PLATFORM_EARNING_CORRECTION (late courier cost),
    // so the reversed-commission figure sums only the first move.
    const commissionReversed = proofRows
      .filter((row) => row.fromAccount === "EARNINGS" && row.toAccount === "PLATFORM" && row.kind === "COMMISSION_REVERSED")
      .reduce((total, row) => total + row.amountPaisa, 0n);

    const inflow = customerPaid + sellerReturned + earningsOut;
    const outflow = sellerPayout + courierCost + refunded + earningsIn;
    const balanced = proofRows.length > 0 && inflow === outflow;

    const ledger = order.ledgerEntries;
    const sale = ledger.find((row) => row.kind === "SALE");
    const commissionRow = ledger.find((row) => row.kind === "COMMISSION");
    const commission = commissionRow && commissionRow.amountPaisa < 0n ? -commissionRow.amountPaisa : 0n;
    const subsidy = order.deliverySubsidies.reduce((total, item) => total + item.platformSharePaisa, 0n);
    const delivery = order.shipment?.customerDeliveryChargePaisa ?? order.deliveryFeePaisa;
    const expectedCustomer = expectedCustomerPaid({
      subtotalPaisa: order.subtotalPaisa,
      platformFundedDiscountPaisa: order.platformFundedDiscountPaisa ?? 0n,
      salePaisa: sale?.amountPaisa ?? null,
      customerDeliveryPaisa: delivery,
      platformSubsidyPaisa: subsidy,
      postedCustomerPaisa: customerPaid,
    });
    const expectedSeller = (sale?.amountPaisa ?? 0n) - commission;
    const expectedCourier = order.shipment?.actualCourierChargePaisa ?? 0n;
    // The journal stores the gross refund; the ledger stores the seller's net
    // debit. Solve each REFUND row back to its gross so the two agree, and so
    // the reversed-commission share implied by the ledger is exact.
    const solvedRefunds = (sale?.amountPaisa ?? 0n) > 0n
      ? ledger.filter((row) => row.kind === "REFUND").map((row) =>
          solveRefund(row.amountPaisa < 0n ? -row.amountPaisa : 0n, sale?.amountPaisa ?? 0n, commission))
      : [];
    const expectedRefundedFromLedger = solvedRefunds.length
      ? solvedRefunds.reduce((total, row) => total + row.refundPaisa, 0n)
      : ledger.filter((row) => row.kind === "REFUND").reduce((total, row) => total + (row.amountPaisa < 0n ? -row.amountPaisa : 0n), 0n);
    const expectedRefunded = expectedRefundedFromLedger;
    const expectedCommissionReversed = solvedRefunds.reduce((total, row) => total + row.commissionReversedPaisa, 0n);

    const posted = proofRows.length > 0;
    const drifted = posted && (
      customerPaid !== expectedCustomer ||
      sellerPayout !== expectedSeller ||
      (expectedCourier > 0n && courierCost !== expectedCourier) ||
      refunded !== expectedRefunded ||
      commissionReversed !== expectedCommissionReversed
    );

    result.set(order.id, {
      sellerOrderId: order.id,
      orderId: order.orderId,
      posted,
      customerPaidPaisa: customerPaid.toString(),
      sellerPayoutPaisa: sellerPayout.toString(),
      courierCostPaisa: courierCost.toString(),
      courierCostKnown: order.shipment?.actualCourierChargePaisa !== null && order.shipment !== null,
      ananEarnedPaisa: (earningsIn - earningsOut).toString(),
      refundedPaisa: refunded.toString(),
      commissionReversedPaisa: commissionReversed.toString(),
      balanced,
      drifted,
      expected: {
        customerPaidPaisa: expectedCustomer.toString(),
        sellerPayoutPaisa: expectedSeller.toString(),
        courierCostPaisa: expectedCourier.toString(),
        refundedPaisa: expectedRefunded.toString(),
        commissionReversedPaisa: expectedCommissionReversed.toString(),
      },
    });
  }
  return result;
}

/**
 * Recover the gross refund from a ledger REFUND row. The ledger stores the
 * seller debit (refund minus the returned commission share), so the gross is
 * the fixed point of `refund = debit + round(commission × refund ÷ sale)`.
 */
export function solveRefund(netDebitPaisa: bigint, salePaisa: bigint, commissionPaisa: bigint) {
  if (salePaisa <= 0n) return { refundPaisa: netDebitPaisa, commissionReversedPaisa: 0n };
  let refundPaisa = netDebitPaisa;
  for (let step = 0; step < 12; step += 1) {
    const share = (commissionPaisa * refundPaisa + salePaisa / 2n) / salePaisa;
    const next = netDebitPaisa + share;
    if (next === refundPaisa) break;
    refundPaisa = next;
  }
  const commissionReversedPaisa = (commissionPaisa * refundPaisa + salePaisa / 2n) / salePaisa;
  return { refundPaisa, commissionReversedPaisa };
}

/**
 * Post the proof for delivered orders that have none yet, including refunds
 * recorded before the journal existed. Bounded and safe to repeat.
 */
export async function ensureDeliveryProofs(client: PrismaService, sellerOrderIds: string[], guard?: AdminSessionGuard): Promise<number> {
  const existing = await client.paymentJournalEntry.findMany({
    where: { sellerOrderId: { in: sellerOrderIds }, kind: "CUSTOMER_PAYMENT" },
    select: { sellerOrderId: true },
  });
  const done = new Set(existing.map((row) => row.sellerOrderId));
  let posted = 0;
  for (const id of sellerOrderIds) {
    if (!done.has(id)) {
      const wrote = await client.$transaction(
        async (tx) => {
          if (guard) await lockAdminSessionForWrite(tx, guard.sessionId, ...(guard.permissions ?? []));
          return postDeliveryProof(tx, id);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      if (wrote) posted += 1;
    }
    await ensureRefundProofs(client, id, guard);
  }
  return posted;
}

/** Rebuild refund proof rows for one seller order from its ledger. */
export async function ensureRefundProofs(client: PrismaService, sellerOrderId: string, guard?: AdminSessionGuard): Promise<number> {
  const [order, ledger, existing] = await Promise.all([
    client.sellerOrder.findUnique({ where: { id: sellerOrderId }, select: { orderId: true } }),
    client.sellerLedgerEntry.findMany({
      where: { sellerOrderId, kind: { in: ["SALE", "COMMISSION", "REFUND"] } },
      select: { kind: true, reference: true, amountPaisa: true },
    }),
    client.paymentJournalEntry.findMany({
      where: { sellerOrderId, kind: "REFUND_TO_CUSTOMER" },
      select: { entryKey: true },
    }),
  ]);
  if (!order) return 0;
  const sale = ledger.find((row) => row.kind === "SALE");
  if (!sale) return 0;
  const commissionRow = ledger.find((row) => row.kind === "COMMISSION");
  const commission = commissionRow && commissionRow.amountPaisa < 0n ? -commissionRow.amountPaisa : 0n;
  const done = new Set(existing.map((row) => row.entryKey));
  let posted = 0;
  for (const row of ledger) {
    if (row.kind !== "REFUND" || row.amountPaisa >= 0n) continue;
    const debit = -row.amountPaisa;
    const reference = row.reference || "refund";
    // Do not skip when the customer row exists: an older partial backfill may
    // have posted the customer and seller rows but missed the commission
    // row. postJournal skips duplicates by entryKey, so reposting is safe.
    void done;
    const solved = solveRefund(debit, sale.amountPaisa, commission);
    const entries = refundEntries({
      sellerOrderId,
      orderId: order.orderId,
      reference,
      refundPaisa: solved.refundPaisa,
      sellerDebitPaisa: debit,
      commissionReversedPaisa: solved.commissionReversedPaisa,
    });
    const count = guard
      ? await client.$transaction(async (tx) => {
          await lockAdminSessionForWrite(tx, guard.sessionId, ...(guard.permissions ?? []));
          return postJournal(tx, entries);
        })
      : await postJournal(client, entries);
    posted += count;
  }
  return posted;
}
