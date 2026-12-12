const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export type CommercePaymentMethod = {
  code: "COD" | "SSLCOMMERZ" | "BKASH_MERCHANT" | "BKASH" | "NAGAD" | "ROCKET" | "UPAY";
  label: string;
  status: "LIVE" | "PARTIAL" | "PLANNED" | "TARGET";
  available: boolean;
  summary: string;
  detail: string | null;
  environment: "live" | "sandbox" | null;
};

export type CommerceCourierPartner = {
  provider: string;
  label: string;
  enabled: boolean;
  hasCredentials: boolean;
  environment: string;
};

export type CommerceDeliveryRate = {
  division: string;
  feePaisa: string;
  freeAboveSubtotalPaisa: string | null;
  minDays: number;
  maxDays: number;
};

export type CommercePolicy = {
  payments: CommercePaymentMethod[];
  paymentLabels: string[];
  paymentSummary: string;
  couriers: CommerceCourierPartner[];
  delivery: {
    rates: CommerceDeliveryRate[];
    divisions: string[];
    divisionCount: number;
    ownRider: boolean;
    courierLabels: string[];
    summary: string;
  };
  generatedAt: string;
};

/**
 * Live payment and delivery choices from the API.
 * Pages read this instead of fixed text, so a public claim can never run
 * ahead of the credentials and switches the server actually holds.
 */
export async function getCommercePolicy(): Promise<CommercePolicy | null> {
  try {
    const response = await fetch(`${apiUrl}/platform/commerce-policy`, { next: { revalidate: 60 } });
    if (!response.ok) return null;
    return (await response.json()) as CommercePolicy;
  } catch {
    return null;
  }
}

export function paymentLabel(policy: CommercePolicy | null, code: CommercePaymentMethod["code"], fallback: string): string {
  return policy?.payments.find((method) => method.code === code)?.label ?? fallback;
}

export function paymentSummary(policy: CommercePolicy | null): string {
  return policy?.paymentSummary ?? "Cash on delivery, card and mobile money options are confirmed at checkout.";
}

export function paymentDetail(policy: CommercePolicy | null, code: CommercePaymentMethod["code"], fallback: string): string {
  const method = policy?.payments.find((item) => item.code === code);
  if (!method) return fallback;
  const environment = method.environment === "sandbox" ? " (test mode)" : method.environment === "live" ? " (live)" : "";
  return `${method.summary}${environment}`;
}

export function deliverySummary(policy: CommercePolicy | null): string {
  return policy?.delivery.summary ?? "Delivery charges are confirmed at checkout.";
}

export function availablePaymentLabels(policy: CommercePolicy | null): string[] {
  if (policy) return policy.paymentLabels;
  return ["Cash on delivery"];
}

const METHOD_LABELS: Record<string, string> = {
  CASH_ON_DELIVERY: "Cash on delivery",
  COD: "Cash on delivery",
  SSLCOMMERZ: "SSLCommerz",
  BKASH_MERCHANT: "bKash merchant",
  BKASH: "bKash",
  NAGAD: "Nagad",
  ROCKET: "Rocket",
  UPAY: "uPay",
};

/** Human label for a stored order payment method code. */
export function methodLabel(value: string | null | undefined): string {
  if (!value) return "Not set";
  return METHOD_LABELS[value] ?? value;
}
