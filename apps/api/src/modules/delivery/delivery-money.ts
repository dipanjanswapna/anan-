/**
 * Delivery money flow — one pure rule for every screen (Admin, seller,
 * customer subset) and for the COD booking amount.
 *
 * Money diagram (per seller parcel):
 *
 *   Customer pays product + delivery together.
 *   - Prepaid online: delivery is inside the payable amount ANAN receives.
 *   - COD: the courier collects product + delivery + COD fee in cash
 *     (`cashCollectionAmountPaisa`) and later remits it; ANAN never calls
 *     that "paid" until collection + remittance are recorded.
 *
 *   OWNER MONEY RULE: Admin takes COMMISSION ONLY.
 *   Seller payable = product (net of seller-borne coupon/loyalty discounts)
 *                    − commission − seller-borne delivery − loyalty share
 *                    ± delivery excess/shortfall ± other adjustments.
 *   Delivery pool  = delivery charged to customer + seller-borne subsidy
 *                    − courier actual cost. Excess goes to the seller,
 *                    shortfall is debited to the seller; Admin never
 *                    profits from or absorbs delivery.
 *
 * Payout itself is a manual record (SellerPayout / COD settle). States are
 * labelled honestly: pending collection → collected by courier → remitted
 * → payable → paid (manual record). Nothing here invents a disbursement.
 */

export type DeliveryMoneyState =
  | "PREPAID"
  | "PENDING_COLLECTION"
  | "COLLECTED_BY_COURIER"
  | "REMITTED"
  | "PAYABLE"
  | "PAID_MANUAL"
  | "RECONCILIATION_REQUIRED"
  | "DISPUTED"
  | "RETURNED_NO_COLLECTION";

export type DeliveryMoneyFlag = {
  code: string;
  severity: "warn" | "info";
  messageEn: string;
  messageBn: string;
};

export type DeliveryMoneyInput = {
  paymentMethod: string;
  paymentStatus: string;
  shipmentStatus?: string | null;
  /** Goods value the seller earns on (line totals minus seller discounts). */
  productPaisa: bigint;
  platformFundedDiscountPaisa?: bigint;
  /** Final delivery fee charged to the customer (incl. COD fee). */
  deliveryChargedPaisa: bigint;
  deliveryGrossPaisa?: bigint | null;
  codFeePaisa?: bigint | null;
  sellerBornePaisa: bigint;
  platformBornePaisa: bigint;
  courierActualPaisa: bigint | null;
  commissionRateBps: number;
  /** This parcel's share of the order COD cash due (multi-seller split). */
  codDueSharePaisa?: bigint | null;
  cod?: {
    status: string;
    expectedPaisa: bigint;
    collectedPaisa: bigint | null;
    remittedPaisa: bigint | null;
    adjustmentPaisa: bigint;
    sellerPayablePaisa: bigint | null;
  } | null;
  /** Ledger adjustments excluding the delivery-subsidy debit (refunds…). */
  otherAdjustmentsPaisa?: bigint;
  /** Whether the seller-borne delivery debit is already in the ledger. */
  sellerBorneDebited?: boolean;
  /** True when this parcel's ledger rows sit in a PAID manual payout. */
  paidOutManually?: boolean;
  delivered?: boolean;
};

export type DeliveryMoneyBreakdown = {
  paymentMethod: string;
  isCod: boolean;
  productPaisa: string;
  platformFundedDiscountPaisa: string;
  deliveryChargedPaisa: string;
  deliveryGrossPaisa: string;
  codFeePaisa: string;
  sellerBornePaisa: string;
  platformBornePaisa: string;
  courierActualPaisa: string | null;
  commissionPaisa: string;
  /** Cash the courier must collect at the door (COD only, else "0"). */
  cashCollectionAmountPaisa: string;
  codExpectedPaisa: string | null;
  codCollectedPaisa: string | null;
  codRemittedPaisa: string | null;
  sellerPayablePaisa: string;
  deliveryPoolNetPaisa: string | null;
  moneyState: DeliveryMoneyState;
  moneyStateLabelEn: string;
  moneyStateLabelBn: string;
  flags: DeliveryMoneyFlag[];
};

const STATE_LABELS: Record<DeliveryMoneyState, { en: string; bn: string }> = {
  PREPAID: { en: "Prepaid online (delivery included)", bn: "অনলাইনে আগেই পরিশোধিত (ডেলিভারি চার্জসহ)" },
  PENDING_COLLECTION: { en: "Pending collection", bn: "টাকা তোলা বাকি" },
  COLLECTED_BY_COURIER: { en: "Collected by courier", bn: "কুরিয়ার টাকা তুলেছে" },
  REMITTED: { en: "Remitted to ANAN", bn: "ANAN-এর কাছে টাকা পৌঁছেছে" },
  PAYABLE: { en: "Payable to seller", bn: "সেলারকে দেওয়ার জন্য প্রস্তুত" },
  PAID_MANUAL: { en: "Paid (manual payout record)", bn: "পরিশোধিত (ম্যানুয়াল পেআউট রেকর্ড)" },
  RECONCILIATION_REQUIRED: { en: "Reconciliation required — amounts differ", bn: "মিলিয়ে দেখা দরকার — অঙ্ক মিলছে না" },
  DISPUTED: { en: "Disputed / held for review", bn: "বিতর্কিত / পর্যালোচনার জন্য আটকে আছে" },
  RETURNED_NO_COLLECTION: { en: "Returned — no COD collected", bn: "ফেরত এসেছে — COD তোলা হয়নি" },
};

export function commissionFor(basePaisa: bigint, rateBps: number): bigint {
  if (rateBps <= 0 || basePaisa <= 0n) return 0n;
  return (basePaisa * BigInt(rateBps) + 5000n) / 10000n;
}

/**
 * Split an order-level COD cash due across seller parcels, proportional to
 * each parcel's product + platform-funded discount + delivery fee, largest
 * remainder first so the parts sum to the due exactly. Booking a courier
 * with the whole order amount on every parcel would collect the customer's
 * cash once per seller — this split is the amount each courier may collect.
 */
export function splitCodDue(
  siblings: Array<{ id: string; subtotalPaisa: bigint; platformFundedDiscountPaisa?: bigint | null; deliveryFeePaisa: bigint }>,
  codDuePaisa: bigint,
  sellerOrderId: string,
): bigint {
  if (siblings.length <= 1) return codDuePaisa;
  const weights = siblings.map((s) => s.subtotalPaisa + (s.platformFundedDiscountPaisa ?? 0n) + s.deliveryFeePaisa);
  const total = weights.reduce((sum, w) => sum + w, 0n);
  if (total <= 0n || codDuePaisa <= 0n) {
    const share = codDuePaisa / BigInt(siblings.length);
    const idx = siblings.findIndex((s) => s.id === sellerOrderId);
    return idx === 0 ? codDuePaisa - share * BigInt(siblings.length - 1) : share;
  }
  const raw = weights.map((w) => (codDuePaisa * w) / total);
  const rems = weights.map((w) => (codDuePaisa * w) % total);
  let remainder = codDuePaisa - raw.reduce((sum, v) => sum + v, 0n);
  const order = rems.map((rem, i) => ({ rem, i })).sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.i - b.i));
  const extra = new Map<number, bigint>();
  for (let k = 0; remainder > 0n && k < order.length; k += 1, remainder -= 1n) {
    extra.set(order[k].i, (extra.get(order[k].i) ?? 0n) + 1n);
  }
  const myIdx = siblings.findIndex((s) => s.id === sellerOrderId);
  if (myIdx < 0) return 0n;
  return raw[myIdx] + (extra.get(myIdx) ?? 0n);
}

export function computeDeliveryMoney(input: DeliveryMoneyInput): DeliveryMoneyBreakdown {
  const isCod = input.paymentMethod === "CASH_ON_DELIVERY";
  const funded = input.platformFundedDiscountPaisa ?? 0n;
  const commissionBase = input.productPaisa + funded;
  const commission = commissionFor(commissionBase, input.commissionRateBps);
  const gross = input.deliveryGrossPaisa ?? input.deliveryChargedPaisa + input.sellerBornePaisa + input.platformBornePaisa;
  const cashCollection = isCod
    ? (input.cod?.expectedPaisa ?? input.codDueSharePaisa ?? input.productPaisa + input.deliveryChargedPaisa)
    : 0n;
  const otherAdjustments = input.otherAdjustmentsPaisa ?? 0n;
  const codAdjustment = input.cod?.adjustmentPaisa ?? 0n;
  const sellerPayable =
    input.cod?.sellerPayablePaisa ??
    commissionBase - commission - input.sellerBornePaisa + otherAdjustments - codAdjustment;
  const poolNet = input.courierActualPaisa === null
    ? null
    : input.deliveryChargedPaisa + input.sellerBornePaisa - input.courierActualPaisa;

  const flags: DeliveryMoneyFlag[] = [];
  if (input.cod && input.codDueSharePaisa != null && input.cod.expectedPaisa !== input.codDueSharePaisa) {
    flags.push({
      code: "COD_EXPECTED_MISMATCH", severity: "warn",
      messageEn: "Courier was told to collect a different amount than this parcel's share of the order COD due.",
      messageBn: "কুরিয়ারকে এই পার্সেলের COD অংশের চেয়ে ভিন্ন অঙ্ক তুলতে বলা হয়েছে।",
    });
  }
  if (input.cod?.collectedPaisa != null && input.cod.collectedPaisa !== input.cod.expectedPaisa) {
    flags.push({
      code: "COD_COLLECTED_MISMATCH", severity: "warn",
      messageEn: "Collected COD differs from the expected amount.",
      messageBn: "তোলা COD টাকা প্রত্যাশিত অঙ্কের সঙ্গে মিলছে না।",
    });
  }
  if (input.cod?.remittedPaisa != null && input.cod.remittedPaisa !== input.cod.expectedPaisa) {
    flags.push({
      code: "COD_REMITTED_MISMATCH", severity: "warn",
      messageEn: "Remitted COD differs from the expected amount.",
      messageBn: "জমা দেওয়া COD টাকা প্রত্যাশিত অঙ্কের সঙ্গে মিলছে না।",
    });
  }
  if (input.courierActualPaisa === null && (input.delivered || input.shipmentStatus === "DELIVERED")) {
    flags.push({
      code: "COURIER_COST_UNKNOWN", severity: "info",
      messageEn: "Courier actual cost is not recorded yet, so the delivery pool cannot be closed.",
      messageBn: "কুরিয়ারের আসল খরচ এখনো লেখা হয়নি, তাই ডেলিভারি পুল বন্ধ করা যাচ্ছে না।",
    });
  }
  if (poolNet !== null && poolNet < 0n) {
    flags.push({
      code: "DELIVERY_POOL_NEGATIVE", severity: "info",
      messageEn: "Courier cost is higher than delivery charged plus seller-borne share; the shortfall is debited to the seller.",
      messageBn: "কুরিয়ার খরচ ডেলিভারি চার্জ ও সেলারের অংশের চেয়ে বেশি; ঘাটতি সেলারের হিসাব থেকে কাটা হবে।",
    });
  }
  if (input.sellerBornePaisa > 0n && input.delivered && input.sellerBorneDebited === false) {
    flags.push({
      code: "SELLER_BORNE_NOT_DEBITED", severity: "warn",
      messageEn: "Seller-borne delivery is not debited in the seller ledger yet (legacy delivered order).",
      messageBn: "সেলারের বহন করা ডেলিভারি চার্জ এখনো সেলার লেজারে কাটা হয়নি (পুরনো ডেলিভারি)।",
    });
  }

  let moneyState: DeliveryMoneyState;
  if (input.paidOutManually || input.cod?.status === "SETTLED") moneyState = "PAID_MANUAL";
  else if (input.cod?.status === "DISPUTED") moneyState = "DISPUTED";
  else if (input.cod?.status === "RECONCILIATION_REQUIRED" || flags.some((f) => f.code.endsWith("_MISMATCH"))) moneyState = "RECONCILIATION_REQUIRED";
  else if (!isCod) moneyState = input.paymentStatus === "PAID" ? "PREPAID" : "PENDING_COLLECTION";
  else if (input.shipmentStatus === "RETURNED" && !input.cod?.collectedPaisa) moneyState = "RETURNED_NO_COLLECTION";
  else if (input.cod?.status === "REMITTED") moneyState = input.delivered ? "PAYABLE" : "REMITTED";
  else if (input.cod?.status === "COLLECTED" || input.cod?.status === "REMITTANCE_PENDING") moneyState = "COLLECTED_BY_COURIER";
  else moneyState = "PENDING_COLLECTION";
  if (moneyState === "REMITTED" && input.delivered) moneyState = "PAYABLE";

  const label = STATE_LABELS[moneyState];
  return {
    paymentMethod: input.paymentMethod,
    isCod,
    productPaisa: input.productPaisa.toString(),
    platformFundedDiscountPaisa: funded.toString(),
    deliveryChargedPaisa: input.deliveryChargedPaisa.toString(),
    deliveryGrossPaisa: gross.toString(),
    codFeePaisa: (input.codFeePaisa ?? 0n).toString(),
    sellerBornePaisa: input.sellerBornePaisa.toString(),
    platformBornePaisa: input.platformBornePaisa.toString(),
    courierActualPaisa: input.courierActualPaisa?.toString() ?? null,
    commissionPaisa: commission.toString(),
    cashCollectionAmountPaisa: cashCollection.toString(),
    codExpectedPaisa: input.cod?.expectedPaisa.toString() ?? null,
    codCollectedPaisa: input.cod?.collectedPaisa?.toString() ?? null,
    codRemittedPaisa: input.cod?.remittedPaisa?.toString() ?? null,
    sellerPayablePaisa: sellerPayable.toString(),
    deliveryPoolNetPaisa: poolNet?.toString() ?? null,
    moneyState,
    moneyStateLabelEn: label.en,
    moneyStateLabelBn: label.bn,
    flags,
  };
}
