declare module "facebook-nodejs-business-sdk" {
  export class FacebookAdsApi {
    constructor(accessToken: string, apiVersion?: string);
    static init(accessToken: string, apiVersion?: string): unknown;
    setDebug(flag: boolean): void;
  }
  export class FacebookAdsApiBatch {
    constructor(api: unknown);
    add(id: string, method: string, path: string, params?: Record<string, unknown>): void;
    execute(): Promise<unknown>;
  }
  export class AbstractCrudObject {
    constructor(id?: string, params?: Record<string, unknown>, parentId?: string | null, api?: FacebookAdsApi);
    id?: string;
    [key: string]: unknown;
  }
  export class AdAccount extends AbstractCrudObject {
    constructor(id?: string, params?: Record<string, unknown>, parentId?: string | null, api?: FacebookAdsApi);
    read(fields?: string[], params?: Record<string, unknown>): Promise<unknown>;
    createCampaign(fields: string[], params: Record<string, unknown>): Promise<unknown>;
    createAdSet(fields: string[], params: Record<string, unknown>): Promise<unknown>;
    createAdCreative(fields: string[], params: Record<string, unknown>): Promise<unknown>;
    createAd(fields: string[], params: Record<string, unknown>): Promise<unknown>;
    getCampaigns(fields?: string[], params?: Record<string, unknown>): Promise<unknown>;
    getAds(fields?: string[], params?: Record<string, unknown>): Promise<unknown>;
    getInsights(fields?: string[], params?: Record<string, unknown>): Promise<unknown>;
    getAdCreatives(fields?: string[], params?: Record<string, unknown>): Promise<unknown>;
  }
  export class Campaign extends AbstractCrudObject {
    static Fields: Record<string, string>;
    static Status: Record<string, string>;
    static Objective: Record<string, string>;
    constructor(id?: string, params?: Record<string, unknown>, parentId?: string | null, api?: FacebookAdsApi);
    read(fields?: string[]): Promise<unknown>;
    update(params?: Record<string, unknown>): Promise<unknown>;
    delete(): Promise<unknown>;
  }
  export class AdSet extends AbstractCrudObject {
    static Fields: Record<string, string>;
    static Status: Record<string, string>;
    constructor(id?: string, params?: Record<string, unknown>);
    update(params?: Record<string, unknown>): Promise<unknown>;
    delete(): Promise<unknown>;
  }
  export class Ad extends AbstractCrudObject {
    static Fields: Record<string, string>;
    static Status: Record<string, string>;
    constructor(id?: string, params?: Record<string, unknown>);
    update(params?: Record<string, unknown>): Promise<unknown>;
    delete(): Promise<unknown>;
  }
  export class AdCreative extends AbstractCrudObject {
    static Fields: Record<string, string>;
    static Status: Record<string, string>;
    constructor(id?: string, params?: Record<string, unknown>, parentId?: string | null, api?: FacebookAdsApi);
  }
  export class UserData {
    setEmail(email: string): this;
    setPhone(phone: string): this;
    setClientIpAddress(ip: string): this;
    setClientUserAgent(ua: string): this;
    setFbc(fbc: string): this;
    setFbp(fbp: string): this;
    setFirstName(v: string): this;
    setLastName(v: string): this;
    setCity(v: string): this;
    setCountry(v: string): this;
    setExternalId(v: string): this;
    setRequestContext(request: unknown, preference?: unknown): this;
  }
  export class CustomData {
    setCurrency(currency: string): this;
    setValue(value: number): this;
    setContentIds(ids: string[]): this;
    setContentType(type: string): this;
    setNumItems(n: number): this;
    setOrderId(id: string): this;
    setStatus(status: string): this;
    setEventSourceUrl(url: string): this;
  }
  export class ServerEvent {
    setEventName(name: string): this;
    setEventTime(unixSeconds: number): this;
    setEventId(id: string): this;
    setUserData(userData: UserData): this;
    setCustomData(customData: CustomData): this;
    setEventSourceUrl(url: string): this;
    setActionSource(source: string): this;
    setRequestContext(request: unknown, preference?: unknown): this;
  }
  export class EventRequest {
    constructor(accessToken: string, pixelId: string);
    setEvents(events: ServerEvent[]): this;
    setTestEventCode(code: string): this;
    execute(): Promise<unknown>;
  }
  export const Preference: {
    new (...args: boolean[]): unknown;
  };
}
