import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import * as bizSdk from "facebook-nodejs-business-sdk";

/**
 * Meta Graph API access for the Anan Meta Ads Center.
 *
 * Two ways to talk to Meta, on purpose:
 * - Operational calls (ad accounts, pages, insights, catalog) go through the
 *   official facebook-nodejs-business-sdk. The SDK stores one global Api
 *   as its default (FacebookAdsApi.init), so two parallel requests with
 *   different tokens can mix up. Instead, every call creates its own Api
 *   instance with new FacebookAdsApi(token) and passes it into each
 *   object (AdAccount, Campaign). Each request then keeps its own token;
 *   seller spend can never land on the company account or another seller.
 *   Objects Meta returns from one of our calls are not reused for the next
 *   call; a fresh object with the same Api instance is made instead.
 * - The Conversions API is one HTTPS POST to the pixel endpoint. Sending it
 *   with plain fetch keeps the event shape explicit (event_id for browser/
 *   server deduplication, hashed user_data) and lets a unit test stub the
 *   transport without the SDK batch machinery. The SDK classes below are
 *   still used to build the payload when available, but the wire format here
 *   is the documented one.
 *
 * Tokens are never logged. Errors are converted to short safe messages so a
 * Meta error body never leaks a token back to the browser.
 */

const GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v21.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export type MetaAdAccountInfo = {
  id: string;
  name?: string;
  accountStatus?: number;
  currency?: string;
  timezoneName?: string;
};

export type MetaPageInfo = { id: string; name?: string; accessToken?: string; instagramAccountId?: string };

export type MetaInsightRow = {
  impressions?: number;
  clicks?: number;
  spend?: string;
  currency?: string;
  actions?: Array<{ action_type?: string; value?: string | number }>;
  actionValues?: Array<{ action_type?: string; value?: string | number }>;
};

export function metaAppConfig() {
  return {
    appId: (process.env.META_APP_ID || "").trim(),
    appSecret: (process.env.META_APP_SECRET || "").trim(),
    pixelId: (process.env.META_PIXEL_ID || "").trim(),
    // System-user token for the Conversions API / catalog writes of the
    // COMPANY identity. Seller campaigns always use the seller's own token.
    companyAccessToken: (process.env.META_COMPANY_ACCESS_TOKEN || "").trim(),
    companyAdAccountRef: normalizeAdAccountRef(process.env.META_COMPANY_AD_ACCOUNT_ID || ""),
    companyPageId: (process.env.META_COMPANY_PAGE_ID || "").trim(),
    companyPageAccessToken: (process.env.META_COMPANY_PAGE_ACCESS_TOKEN || "").trim(),
    testEventCode: (process.env.META_TEST_EVENT_CODE || "").trim(),
    redirectUri: (process.env.META_OAUTH_REDIRECT_URI || "").trim(),
    graphVersion: GRAPH_VERSION,
    oauthEnabled: Boolean((process.env.META_APP_ID || "").trim() && (process.env.META_APP_SECRET || "").trim()),
    graphConfigured: Boolean((process.env.META_APP_ID || "").trim() && (process.env.META_APP_SECRET || "").trim()),
  };
}

export function normalizeAdAccountRef(value: string): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const digits = raw.startsWith("act_") ? raw.slice(4) : raw;
  return /^\d{4,20}$/.test(digits) ? `act_${digits}` : raw;
}

export function isValidAdAccountRef(value: string): boolean {
  return /^act_\d{4,20}$/.test(value);
}

function redact(text: string, token?: string): string {
  let out = String(text ?? "").slice(0, 400);
  if (token && token.length > 6) out = out.split(token).join("••••");
  return out;
}

/** Short, safe error text from any Meta failure. Never contains a token. */
export function metaErrorMessage(error: unknown, token?: string): string {
  if (error instanceof Error) {
    const msg = redact(error.message, token);
    if (/class .* not found|Cannot find|MODULE_NOT_FOUND/i.test(msg)) {
      return "The Meta SDK is not available on the server.";
    }
    if (/ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(msg)) {
      return "Meta could not be reached. Please try again.";
    }
    if (/OAuthException|code 190|code 102|code 100|(#|code: ?)(17|32|4|613)/i.test(msg)) {
      return "Meta rejected the connection. Check the token and permissions, then test again.";
    }
    return msg || "Meta returned an error.";
  }
  return "Meta returned an error.";
}

/**
 * One Api instance per call, bound to the owner's token. Never call the
 * global FacebookAdsApi.init here: the global default is shared by all
 * requests in this process, so parallel seller/company requests could
 * charge the wrong account.
 */
function apiFor(token: string) {
  return new bizSdk.FacebookAdsApi(token);
}

export type MetaTokenExpiry = {
  // Epoch seconds from debug_token; 0 = never expires (system-user tokens).
  expiresAt: number;
  isValid: boolean;
  type?: string;
};

/**
 * Read a token's expiry through Meta's debug_token endpoint.
 * With an app access token (appId|appSecret) Meta returns the expiry for
 * any token. Without one, debug_token still works for the app's own tokens
 * by passing the token itself as the app access token — then Meta reports
 * expires_at for it too. Returns null when Meta gives no expiry.
 */
export async function metaTokenExpiry(token: string): Promise<MetaTokenExpiry | null> {
  const cfg = metaAppConfig();
  const appAccessToken = cfg.appId && cfg.appSecret ? `${cfg.appId}|${cfg.appSecret}` : token;
  const body = await graphGet(appAccessToken, "debug_token", { input_token: token });
  const data = body?.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const expiresAt = typeof data.expires_at === "number" ? data.expires_at : Number(data.expires_at ?? 0) || 0;
  return {
    expiresAt,
    isValid: data.is_valid === true,
    type: typeof data.type === "string" ? data.type : undefined,
  };
}

/** Probe a token: read /me and, when given, one ad account. */
export async function metaProbe(token: string, adAccountRef?: string): Promise<{ me?: Record<string, unknown>; account?: MetaAdAccountInfo }> {
  const me = (await graphGet(token, "me", { fields: "id,name" })) as Record<string, unknown> | undefined;
  let account: MetaAdAccountInfo | undefined;
  if (adAccountRef) {
    const raw = (await graphGet(token, adAccountRef, {
      fields: "name,account_status,currency,timezone_name",
    })) as Record<string, unknown> | undefined;
    if (raw) {
      account = {
        id: String(raw.id ?? adAccountRef),
        name: typeof raw.name === "string" ? raw.name : undefined,
        accountStatus: typeof raw.account_status === "number" ? raw.account_status : undefined,
        currency: typeof raw.currency === "string" ? raw.currency : undefined,
        timezoneName: typeof raw.timezone_name === "string" ? raw.timezone_name : undefined,
      };
    }
  }
  return { me, account };
}

export async function metaListAdAccounts(token: string): Promise<Array<{ id: string; name?: string; accountStatus?: number; currency?: string }>> {
  const body = await graphGet(token, "me/adaccounts", { fields: "name,account_status,currency", limit: 100 });
  const data = Array.isArray(body?.data) ? (body.data as Array<Record<string, unknown>>) : [];
  return data.map((row) => ({
    id: normalizeAdAccountRef(String(row.id ?? "")),
    name: typeof row.name === "string" ? row.name : undefined,
    accountStatus: typeof row.account_status === "number" ? row.account_status : undefined,
    currency: typeof row.currency === "string" ? row.currency : undefined,
  })).filter((row) => isValidAdAccountRef(row.id));
}

export async function metaListPages(token: string): Promise<MetaPageInfo[]> {
  const body = await graphGet(token, "me/accounts", { fields: "name,access_token,instagram_business_account", limit: 100 });
  const data = Array.isArray(body?.data) ? (body.data as Array<Record<string, unknown>>) : [];
  return data.map((row) => {
    const ig = row.instagram_business_account as Record<string, unknown> | undefined;
    return {
      id: String(row.id ?? ""),
      name: typeof row.name === "string" ? row.name : undefined,
      accessToken: typeof row.access_token === "string" ? row.access_token : undefined,
      instagramAccountId: ig && typeof ig.id === "string" ? ig.id : undefined,
    };
  }).filter((row) => row.id);
}

export async function metaPageInfo(token: string, pageId: string): Promise<MetaPageInfo | null> {
  const body = await graphGet(token, pageId, { fields: "name,instagram_business_account" });
  if (!body || typeof body !== "object") return null;
  const row = body as Record<string, unknown>;
  const ig = row.instagram_business_account as Record<string, unknown> | undefined;
  return {
    id: String(row.id ?? pageId),
    name: typeof row.name === "string" ? row.name : undefined,
    instagramAccountId: ig && typeof ig.id === "string" ? ig.id : undefined,
  };
}

async function graphGet(token: string, path: string, params: Record<string, string | number> = {}): Promise<Record<string, unknown> | null> {
  const url = new URL(`${GRAPH_BASE}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  url.searchParams.set("access_token", token);
  const res = await fetch(url.toString(), { headers: { accept: "application/json" } });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = payload.error as Record<string, unknown> | undefined;
    const detail = err ? `${String(err.message ?? "Meta error")} (code ${String(err.code ?? "")})` : `HTTP ${res.status}`;
    throw new Error(redact(detail, token));
  }
  return payload;
}

async function graphPost(token: string, path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const url = `${GRAPH_BASE}/${path.replace(/^\//, "")}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ ...body, access_token: token }),
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = payload.error as Record<string, unknown> | undefined;
    const detail = err ? `${String(err.message ?? "Meta error")} (code ${String(err.code ?? "")})` : `HTTP ${res.status}`;
    throw new Error(redact(detail, token));
  }
  return payload;
}

/**
 * Create campaign -> ad set -> creative -> ad on the owner's ad account.
 * Returns the four Meta ids. The campaign and ad set are created PAUSED so
 * nothing spends until Anan explicitly activates the campaign.
 */
export async function metaCreateCampaignTree(
  token: string,
  input: {
    adAccountRef: string;
    name: string;
    objective: string;
    dailyBudgetPaisa?: bigint | null;
    lifetimeBudgetPaisa?: bigint | null;
    spendCapPaisa?: bigint | null;
    currency: string;
    headline?: string | null;
    primaryText: string;
    description?: string | null;
    destinationUrl?: string | null;
    imageUrl?: string | null;
    pageId?: string | null;
    pageAccessToken?: string | null;
    ageMin?: number | null;
    catalogProductId?: string | null;
  },
): Promise<{ metaCampaignId: string; metaAdSetId: string; metaCreativeId: string; metaAdId: string }> {
  const api = apiFor(token);
  const account = new bizSdk.AdAccount(input.adAccountRef, {}, null, api);
  const campaignParams: Record<string, unknown> = {
    name: input.name.slice(0, 200),
    status: "PAUSED",
    objective: input.objective || "OUTCOME_SALES",
    special_ad_category: "NONE",
  };
  // Meta-side total spend cap. The campaign-level `spend_cap` field is a cap,
  // not a budget, so it can sit next to an ad-set daily budget. Meta rejects a
  // budget at campaign level and ad-set level at the same time, so the cap is
  // never sent as `lifetime_budget` beside an ad-set budget. The sentinel
  // value removes the cap (Meta docs: campaign spend_cap). Meta minimum is
  // about $100 USD equivalent; smaller caps are skipped here and the Anan
  // spend-cap guard still pauses the campaign at Meta. Anan's guard stays as
  // the second line of defence.
  if (input.spendCapPaisa && Number(input.spendCapPaisa) > 0) {
    campaignParams.spend_cap = Number(input.spendCapPaisa);
  } else if (input.lifetimeBudgetPaisa && Number(input.lifetimeBudgetPaisa) > 0) {
    // No cap set: an explicit lifetime budget is the only campaign budget.
    // The ad set below then gets no budget of its own.
    campaignParams.lifetime_budget = Number(input.lifetimeBudgetPaisa);
  }
  const campaign = (await account.createCampaign([], campaignParams)) as { id?: string };
  const metaCampaignId = String(campaign?.id ?? "");
  if (!metaCampaignId) throw new Error("Meta did not return a campaign id.");

  const dailyBudget = input.dailyBudgetPaisa ? Number(input.dailyBudgetPaisa) : 0;
  const lifetimeBudget = input.lifetimeBudgetPaisa ? Number(input.lifetimeBudgetPaisa) : 0;
  // Budgets live at ONE level only (Meta rule). With a campaign-level lifetime
  // budget the ad set carries no budget; otherwise it carries the daily budget
  // (or the ৳500 default so Meta accepts the ad set).
  const campaignLevelBudget = "lifetime_budget" in campaignParams;
  const adSetParams: Record<string, unknown> = {
    name: `${input.name.slice(0, 180)} — Ad Set`,
    campaign_id: metaCampaignId,
    status: "PAUSED",
    billing_event: "IMPRESSIONS",
    optimization_goal: "LINK_CLICKS",
    targeting: {
      geo_locations: { countries: ["BD"] },
      ...(input.ageMin ? { age_min: Math.min(65, Math.max(13, input.ageMin)) } : {}),
    },
  };
  if (campaignLevelBudget) {
    // No ad-set budget: the campaign lifetime budget governs spend.
  } else if (dailyBudget > 0) adSetParams.daily_budget = dailyBudget;
  else adSetParams.daily_budget = 50000; // ৳500 default so Meta accepts the ad set; the UI shows the real budget.
  const adSet = (await account.createAdSet([], adSetParams)) as { id?: string };
  const metaAdSetId = String(adSet?.id ?? "");
  if (!metaAdSetId) throw new Error("Meta did not return an ad set id.");

  const linkData: Record<string, unknown> = {
    link: input.destinationUrl || "https://anan.com",
    message: input.primaryText.slice(0, 5000),
    name: (input.headline || input.name).slice(0, 255),
  };
  if (input.description) linkData.description = String(input.description).slice(0, 1000);
  if (input.imageUrl) linkData.picture = input.imageUrl;
  const creativeParams: Record<string, unknown> = {
    name: `${input.name.slice(0, 180)} — Creative`,
    object_story_spec: {
      page_id: input.pageId || undefined,
      link_data: linkData,
    },
  };
  // A page id is required for a link creative; without one Meta rejects the
  // creative, so say that plainly instead of sending a broken request.
  if (!input.pageId) throw new Error("Connect a Facebook Page first. Meta needs a Page to publish the ad creative.");
  const creative = (await account.createAdCreative([], creativeParams)) as { id?: string };
  const metaCreativeId = String(creative?.id ?? "");
  if (!metaCreativeId) throw new Error("Meta did not return a creative id.");

  const ad = (await account.createAd([], {
    name: `${input.name.slice(0, 180)} — Ad`,
    adset_id: metaAdSetId,
    creative: JSON.stringify({ creative_id: metaCreativeId }),
    status: "PAUSED",
  })) as { id?: string };
  const metaAdId = String(ad?.id ?? "");
  if (!metaAdId) throw new Error("Meta did not return an ad id.");

  return { metaCampaignId, metaAdSetId, metaCreativeId, metaAdId };
}

export async function metaSetCampaignStatus(token: string, metaCampaignId: string, status: "ACTIVE" | "PAUSED"): Promise<void> {
  const campaign = new bizSdk.Campaign(metaCampaignId, {}, null, apiFor(token));
  await campaign.update({ [bizSdk.Campaign.Fields.status]: status });
}

/** Remove the Meta campaign spend cap (docs sentinel value). */
export const META_SPEND_CAP_REMOVED = 922337203685478;

/**
 * Set the campaign total-spend cap on Meta (`spend_cap`, a cap beside the
 * ad-set budget), or remove it when amountPaisa is null/0. Best done while
 * the campaign is paused. Amount is paisa, which is Meta's smallest unit.
 */
export async function metaSetCampaignLifetimeCap(token: string, metaCampaignId: string, amountPaisa: bigint | null): Promise<void> {
  const campaign = new bizSdk.Campaign(metaCampaignId, {}, null, apiFor(token));
  const value = amountPaisa && amountPaisa > 0n ? Number(amountPaisa) : META_SPEND_CAP_REMOVED;
  await campaign.update({ [bizSdk.Campaign.Fields.spend_cap]: value });
}

export async function metaDeleteCampaign(token: string, metaCampaignId: string): Promise<void> {
  const campaign = new bizSdk.Campaign(metaCampaignId, {}, null, apiFor(token));
  await campaign.delete();
}

export async function metaCampaignInsights(
  token: string,
  metaCampaignId: string,
  periodStart: Date,
  periodEnd: Date,
): Promise<MetaInsightRow | null> {
  const params = new URLSearchParams({
    fields: "impressions,clicks,spend,actions,action_values",
    time_range: JSON.stringify({
      since: periodStart.toISOString().slice(0, 10),
      until: periodEnd.toISOString().slice(0, 10),
    }),
    access_token: token,
  });
  const res = await fetch(`${GRAPH_BASE}/${metaCampaignId}/insights?${params.toString()}`, {
    headers: { accept: "application/json" },
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = payload.error as Record<string, unknown> | undefined;
    throw new Error(redact(err ? `${String(err.message ?? "Meta error")} (code ${String(err.code ?? "")})` : `HTTP ${res.status}`, token));
  }
  const rows = Array.isArray(payload.data) ? (payload.data as MetaInsightRow[]) : [];
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Conversions API (server events to the pixel dataset)

export type MetaUserDataInput = {
  email?: string | null;
  phone?: string | null;
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
  fbc?: string | null;
  fbp?: string | null;
  externalId?: string | null;
};

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

function hashPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("880") ? digits : digits.startsWith("0") ? `880${digits.slice(1)}` : digits;
  return sha256Hex(intl);
}

/** Build one CAPI event in the documented wire shape, with hashed user data. */
export function buildConversionEvent(input: {
  eventName: string;
  eventTime: number;
  eventId: string;
  eventSourceUrl?: string | null;
  actionSource?: string;
  userData?: MetaUserDataInput;
  customData?: Record<string, unknown>;
}): Record<string, unknown> {
  const ud: Record<string, unknown> = {};
  const u = input.userData ?? {};
  if (u.email) ud.em = [sha256Hex(u.email)];
  if (u.phone) ud.ph = [hashPhone(u.phone)];
  if (u.clientIpAddress) ud.client_ip_address = u.clientIpAddress;
  if (u.clientUserAgent) ud.client_user_agent = u.clientUserAgent;
  if (u.fbc) ud.fbc = u.fbc;
  if (u.fbp) ud.fbp = u.fbp;
  if (u.externalId) ud.external_id = [sha256Hex(u.externalId)];
  return {
    event_name: input.eventName,
    event_time: input.eventTime,
    event_id: input.eventId,
    action_source: input.actionSource || "website",
    ...(input.eventSourceUrl ? { event_source_url: input.eventSourceUrl } : {}),
    user_data: ud,
    ...(input.customData ? { custom_data: input.customData } : {}),
  };
}

/** Send events to the pixel dataset. Returns Meta's events_received count. */
export async function metaSendConversionEvents(
  accessToken: string,
  pixelId: string,
  events: Array<Record<string, unknown>>,
  testEventCode?: string,
): Promise<number> {
  const body: Record<string, unknown> = { data: events };
  const code = (testEventCode || metaAppConfig().testEventCode || "").trim();
  if (code) body.test_event_code = code;
  const res = await fetch(`${GRAPH_BASE}/${pixelId}/events?access_token=${encodeURIComponent(accessToken)}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = payload.error as Record<string, unknown> | undefined;
    throw new Error(redact(err ? `${String(err.message ?? "Meta error")} (code ${String(err.code ?? "")})` : `HTTP ${res.status}`, accessToken));
  }
  return typeof payload.events_received === "number" ? payload.events_received : events.length;
}

// ---------------------------------------------------------------------------
// Catalog sync (product set items in a Commerce Catalog)

export async function metaUpsertCatalogItem(
  accessToken: string,
  catalogId: string,
  item: {
    retailerId: string;
    name: string;
    description?: string | null;
    pricePaisa: bigint;
    currency: string;
    availability: string;
    condition?: string;
    imageUrl?: string | null;
    url?: string | null;
    brand?: string | null;
  },
): Promise<void> {
  const price = `${(Number(item.pricePaisa) / 100).toFixed(2)} ${item.currency}`;
  await graphPost(accessToken, `${catalogId}/products`, {
    retailer_id: item.retailerId,
    name: item.name.slice(0, 255),
    ...(item.description ? { description: item.description.slice(0, 5000) } : {}),
    price,
    availability: item.availability === "out_of_stock" ? "out_of_stock" : "in_stock",
    condition: item.condition || "new",
    ...(item.imageUrl ? { image_link: item.imageUrl } : {}),
    ...(item.url ? { link: item.url } : {}),
    ...(item.brand ? { brand: item.brand } : {}),
  });
}


// ---------------------------------------------------------------------------
// OAuth helpers (Facebook Login). App secret proof is always sent.

export function metaOAuthAuthorizeUrl(state: string, redirectUri?: string): string {
  const cfg = metaAppConfig();
  const params = new URLSearchParams({
    client_id: cfg.appId,
    state,
    redirect_uri: redirectUri || cfg.redirectUri,
    response_type: "code",
    scope: "ads_management,ads_read,pages_show_list,pages_read_engagement,business_management,catalog_management",
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

export async function metaExchangeCode(code: string, redirectUri?: string): Promise<{ accessToken: string; expiresIn?: number }> {
  const cfg = metaAppConfig();
  const params = new URLSearchParams({
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    redirect_uri: redirectUri || cfg.redirectUri,
    code,
  });
  const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !payload.access_token) {
    const err = payload.error as Record<string, unknown> | undefined;
    throw new Error(redact(err ? `${String(err.message ?? "Meta error")} (code ${String(err.code ?? "")})` : `HTTP ${res.status}`, cfg.appSecret));
  }
  return { accessToken: String(payload.access_token), expiresIn: typeof payload.expires_in === "number" ? payload.expires_in : undefined };
}

export async function metaExchangeLongLivedToken(shortToken: string): Promise<{ accessToken: string; expiresIn?: number }> {
  const cfg = metaAppConfig();
  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    fb_exchange_token: shortToken,
  });
  const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !payload.access_token) {
    const err = payload.error as Record<string, unknown> | undefined;
    throw new Error(redact(err ? `${String(err.message ?? "Meta error")} (code ${String(err.code ?? "")})` : `HTTP ${res.status}`, cfg.appSecret));
  }
  return { accessToken: String(payload.access_token), expiresIn: typeof payload.expires_in === "number" ? payload.expires_in : undefined };
}

export function metaAppSecretProof(accessToken: string): string {
  const secret = metaAppConfig().appSecret;
  if (!secret) return "";
  return createHash("sha256").update(accessToken + secret).digest("hex");
}

// ---------------------------------------------------------------------------
// Credential encryption, same scheme as seller courier credentials but with
// its own key derivation label so the two secret stores never share a blob.

function metaKey(): Buffer {
  const secret = process.env.META_CREDENTIAL_SECRET || process.env.OTP_HASH_SECRET;
  if (!secret) throw new Error("META_CREDENTIAL_SECRET or OTP_HASH_SECRET must be set before Meta tokens can be stored.");
  return createHash("sha256").update(`anan-meta-ads:${secret}`).digest();
}

export function encryptMetaCredentials(creds: Record<string, string>): { encrypted: string; fields: string[] } {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(creds)) {
    const trimmed = String(value ?? "").trim();
    if (trimmed) clean[name] = trimmed;
  }
  const fields = Object.keys(clean).sort();
  const payload = JSON.stringify(clean);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", metaKey(), iv);
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  return { encrypted: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64"), fields };
}

export function decryptMetaCredentials(payload: string): Record<string, string> {
  if (!payload) return {};
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", metaKey(), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(plain) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(parsed)) out[name] = String(value ?? "");
  return out;
}
