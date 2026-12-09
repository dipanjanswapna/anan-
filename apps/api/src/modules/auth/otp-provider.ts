/**
 * Which SMS path delivers verification codes.
 *
 * - `mock`: nothing leaves the process. Free to use in development and tests.
 * - `bulksmsbd`: real SMS through https://bulksmsbd.net.
 * - `generic`: the older JSON adapter (`OTP_DELIVERY_URL` + `OTP_DELIVERY_TOKEN`).
 * - `none`: nothing is configured, so OTP requests answer 503.
 */
export type OtpProvider = "mock" | "bulksmsbd" | "generic" | "none";

export interface OtpProviderInput {
  /** Raw `OTP_PROVIDER` value. Empty or `auto` means "choose by configured credentials". */
  requested?: string | null;
  apiKey?: string | null;
  senderId?: string | null;
  deliveryUrl?: string | null;
  deliveryToken?: string | null;
  nodeEnv?: string | null;
}

function present(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function isProductionEnv(nodeEnv: string | null | undefined): boolean {
  return nodeEnv === "production";
}

/**
 * Resolve the provider from the environment.
 *
 * An explicit `OTP_PROVIDER` wins. `mock` is downgraded to `none` in
 * production, so a mis-set variable can never print codes on a live site.
 * `auto` (or unset) prefers real credentials and falls back to the mock only
 * outside production.
 */
export function resolveOtpProvider(input: OtpProviderInput): OtpProvider {
  const requested = (input.requested ?? "").trim().toLowerCase();
  const production = isProductionEnv(input.nodeEnv);
  const bulkReady = present(input.apiKey) && present(input.senderId);
  const genericReady = present(input.deliveryUrl) && present(input.deliveryToken);

  switch (requested) {
    case "mock":
      return production ? "none" : "mock";
    case "bulksmsbd":
      return bulkReady ? "bulksmsbd" : "none";
    case "generic":
      return genericReady ? "generic" : "none";
    case "none":
      return "none";
    case "":
    case "auto":
      if (bulkReady) return "bulksmsbd";
      if (genericReady) return "generic";
      return production ? "none" : "mock";
    default:
      // An unknown value is a configuration mistake: fail closed.
      return "none";
  }
}
