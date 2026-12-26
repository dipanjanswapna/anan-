import { serverFetch } from "./server-fetch";
export type AuthFeatures = {
  smsOtpEnabled: boolean;
  smsProviderConfigured: boolean;
};

/**
 * Public runtime flags for login, signup and checkout copy. Defaults to SMS
 * off when the API is unreachable, so the site never offers a code it cannot
 * deliver.
 */
export async function getAuthFeatures(): Promise<AuthFeatures> {
  const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
  try {
    const response = await serverFetch(`${apiUrl}/auth/sms-policy`, { cache: "no-store" });
    if (!response.ok) return { smsOtpEnabled: false, smsProviderConfigured: false };
    const data = (await response.json()) as Partial<AuthFeatures>;
    return {
      smsOtpEnabled: data.smsOtpEnabled === true,
      smsProviderConfigured: data.smsProviderConfigured === true,
    };
  } catch {
    return { smsOtpEnabled: false, smsProviderConfigured: false };
  }
}
