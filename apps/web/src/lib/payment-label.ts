/**
 * Customer-facing payment state.
 *
 * "Unpaid" is wrong for cash on delivery: the buyer has not failed to pay,
 * the cash is simply collected by the courier at the door. The order itself
 * becomes PAID when the last parcel of that order is delivered, so this label
 * only explains what is still to happen before that point.
 */
const PLAIN: Record<string, string> = {
  PAID: "Paid",
  REFUNDED: "Refunded",
  PARTIALLY_REFUNDED: "Partly refunded",
  FAILED: "Payment failed",
  UNPAID: "Awaiting payment",
};

export function paymentLabel(method: string, status: string): string {
  const normal = (status ?? "").toUpperCase();
  if (method === "CASH_ON_DELIVERY") {
    if (normal === "PAID") return "Cash collected";
    if (normal === "REFUNDED") return "Refunded";
    if (normal === "PARTIALLY_REFUNDED") return "Partly refunded";
    return "Cash on delivery — pay the courier";
  }
  return PLAIN[normal] ?? normal.replaceAll("_", " ").toLowerCase();
}
