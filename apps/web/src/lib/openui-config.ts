/** Shared defaults for OpenUI Gateway and OpenUI Cloud URLs. */

export const DEFAULT_OPENUI_GATEWAY_URL = "https://api.thesys.dev/v1";
export const DEFAULT_OPENUI_CLOUD_URL = "https://api.thesys.dev";

/** OpenAI-compatible Gateway base URL (ends with /v1). */
export function gatewayBaseUrl(envUrl?: string): string {
  const trimmed = (envUrl ?? "").trim().replace(/\/+$/, "");
  return trimmed || DEFAULT_OPENUI_GATEWAY_URL;
}

/** OpenUI Cloud origin (no /v1), derived from the same override. */
export function cloudBaseUrl(envUrl?: string): string {
  const trimmed = (envUrl ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_OPENUI_CLOUD_URL;
  return trimmed.replace(/\/v1$/, "");
}
