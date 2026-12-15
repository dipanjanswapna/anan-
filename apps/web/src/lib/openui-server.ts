/** Server-only OpenUI Cloud client for Gateway conversations and frontend tokens. */

import { OpenUIClient } from "@openuidev/server";
import { cloudBaseUrl } from "@/lib/openui-config";

export const OPENUI_APP_ID = "anan-admin-assistant";

/** Fixed app id for this product; never derived from the API key. */
export function openUIAppId(): string {
  return (process.env.OPENUI_APP_ID ?? "").trim() || OPENUI_APP_ID;
}

export class OpenUINotConfiguredError extends Error {
  constructor() {
    super("OpenUI Gateway is not configured. Set THESYS_API_KEY on the server (see docs/admin/openui-assistant.md).");
    this.name = "OpenUINotConfiguredError";
  }
}

let cached: { apiKey: string; baseUrl: string; appId: string; client: OpenUIClient } | null = null;

/**
 * Reads THESYS_API_KEY on the server. appId is a fixed value for this product,
 * never derived from the key.
 */
export function getOpenUIClient(): OpenUIClient {
  const apiKey = (process.env.THESYS_API_KEY ?? "").trim();
  if (!apiKey) throw new OpenUINotConfiguredError();
  const baseUrl = cloudBaseUrl(process.env.OPENUI_GATEWAY_URL);
  const appId = openUIAppId();
  if (!cached || cached.apiKey !== apiKey || cached.baseUrl !== baseUrl || cached.appId !== appId) {
    cached = { apiKey, baseUrl, appId, client: new OpenUIClient({ apiKey, baseUrl, appId }) };
  }
  return cached.client;
}
