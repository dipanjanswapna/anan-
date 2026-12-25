"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, LoaderCircle, MapPin, PlugZap, ShieldCheck, Star, Trash2 } from "lucide-react";
import { toast } from "@/components/toast";
import { BangladeshAddressPicker, type GeoPatch } from "@/components/bangladesh-address-picker";

type Courier = {
  provider: string;
  label: string;
  requiredFields: string[];
  account: {
    id: string;
    provider: string;
    label: string;
    isActive: boolean;
    isDefault: boolean;
    connectionStatus: string;
    lastTestedAt: string | null;
    lastTestError: string | null;
    configuredFields: string[];
    hasCredentials: boolean;
    approvalStatus?: string;
    reviewNote?: string | null;
    approvedAt?: string | null;
    suspendedAt?: string | null;
  } | null;
  platformReady: boolean;
};

type Pickup = {
  id: string;
  label: string;
  contactName: string | null;
  phone: string | null;
  addressLine: string;
  area: string | null;
  upazila: string | null;
  district: string | null;
  division: string | null;
  postalCode: string | null;
  isDefault: boolean;
  pickupType?: string;
  businessName?: string | null;
  altPhone?: string | null;
  pickupDays?: string[];
  startTime?: string | null;
  endTime?: string | null;
  verificationStatus?: string;
  verificationNote?: string | null;
  timeline?: Array<{ id: string; action: string; actorRole: string; note: string | null; createdAt: string }>;
};
type PickupFormState = {
  label: string; contactName: string; phone: string; altPhone: string; addressLine: string; area: string;
  upazila: string; district: string; division: string; postalCode: string; pickupType: string;
  businessName: string; designation: string; landmark: string; mapLink: string; pickupDays: string;
  startTime: string; endTime: string; preferredTime: string; emergencyContactName: string;
  emergencyContactPhone: string; riderInstructions: string;
};
const EMPTY_PICKUP_FORM: PickupFormState = {
  label: "", contactName: "", phone: "", altPhone: "", addressLine: "", area: "",
  upazila: "", district: "", division: "", postalCode: "", pickupType: "SHOP",
  businessName: "", designation: "", landmark: "", mapLink: "", pickupDays: "",
  startTime: "", endTime: "", preferredTime: "", emergencyContactName: "",
  emergencyContactPhone: "", riderInstructions: "",
};
const PICKUP_TYPES = ["SHOP", "MAIN_WAREHOUSE", "BRANCH", "PICKUP_POINT", "RETURN", "FULFILLMENT", "OTHER"] as const;
const PICKUP_FIELD_LABELS: Record<keyof PickupFormState, string> = {
  label: "Label", contactName: "Contact name", phone: "Phone (01XXXXXXXXX)", altPhone: "Alternate phone",
  addressLine: "Full address *", area: "Area", upazila: "Upazila", district: "District", division: "Division",
  postalCode: "Postal code", pickupType: "Pickup type", businessName: "Business name",
  designation: "Contact designation", landmark: "Landmark", mapLink: "Map link",
  pickupDays: "Pickup days (comma: SAT,SUN,MON)", startTime: "Start time (HH:MM)", endTime: "End time (HH:MM)",
  preferredTime: "Preferred time", emergencyContactName: "Emergency contact name",
  emergencyContactPhone: "Emergency contact phone", riderInstructions: "Rider instructions",
};

const fieldClass = "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";

/**
 * Human labels for each courier's credential fields. The API still keys
 * everything by the env-var names; only these labels are shown to sellers.
 */
const FIELD_LABELS: Record<string, string> = {
  PAPERFLY_USERNAME: "Merchant panel user name",
  PAPERFLY_PASSWORD: "Merchant panel password",
  PAPERFLY_API_KEY: "Paperfly key (paperflykey)",
    STEADFAST_API_KEY: "Api-Key (API key)",
  STEADFAST_API_SECRET: "Secret-Key (secret key)",
  PATHAO_API_KEY: "API key",
  PATHAO_API_SECRET: "API secret",
  PATHAO_USERNAME: "User name",
  PATHAO_PASSWORD: "Password",
  REDX_API_KEY: "API access token",
  REDX_ENVIRONMENT: "Token type",
  CARRYBEE_CLIENT_ID: "Client ID",
  CARRYBEE_CLIENT_SECRET: "Client secret",
  CARRYBEE_CLIENT_CONTEXT: "Client context",
  ECOURIER_API_KEY: "API key",
  ECOURIER_API_SECRET: "API secret",
  ECOURIER_USER_ID: "User ID",
};

/**
 * Where a seller finds each courier's keys. Shown under the credential
 * fields so a seller in any district can connect without guessing.
 */
const FIELD_HINTS: Record<string, string> = {
  STEADFAST_API_KEY: "Your Api-Key from the Steadfast merchant panel (API keys section). Sent as the Api-Key header on every call.",
  STEADFAST_API_SECRET: "Your Secret-Key from the same panel. Sent as the Secret-Key header. Keep it secret — anyone with both keys can book on your account.",
  PAPERFLY_USERNAME: "Your Paperfly merchant panel user name. Same login as paperfly.com.bd merchant panel.",
  PAPERFLY_PASSWORD: "Your Paperfly merchant panel password.",
  PAPERFLY_API_KEY: "The paperflykey from your Paperfly merchant panel (Developer / API settings). It is sent as the paperflykey header with every booking.",
  REDX_API_KEY: "Your API access token (Bearer token) from the REDX merchant panel. ANAN sends it as the API-ACCESS-TOKEN header. A sandbox token works only with sandbox selected below.",
  REDX_ENVIRONMENT: "Pick sandbox for a test token, production for a live token. Wrong choice = test connection fails.",
};

/** One-line note per courier, shown above its fields. */
const PROVIDER_NOTES: Record<string, string> = {
  STEADFAST: "Steadfast (Packzy) collects from your pickup address and delivers nationwide. Each key belongs to one business profile. Test connection checks your balance — it never books a parcel. A rider-noted delivery waits for Steadfast confirmation before ANAN counts it delivered.",
  REDX: "REDX (OpenAPI) collects from your pickup store and delivers nationwide. Each token belongs to one merchant account. Test connection reads your REDX area list — it never books a parcel. In Seller delivery details you can load your own REDX areas and pickup stores.",
  PAPERFLY: "Paperfly collects from your pickup address anywhere in Bangladesh and delivers nationwide. Delivery charge depends on your Paperfly merchant rate and the parcel zone. The charge for your exact parcel is calculated at booking.",
};

function fieldLabel(fieldName: string): string {
  return FIELD_LABELS[fieldName] ?? fieldName.replace(/_/g, " ").toLowerCase();
}

/**
 * The Admin decision on a saved account, shown next to the technical
 * connection state. A good connection test is not an approval.
 */
function approvalBadge(account: { approvalStatus?: string }) {
  const status = account.approvalStatus ?? "PENDING";
  if (status === "APPROVED") return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Approved by Admin</span>;
  if (status === "REJECTED") return <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">Rejected by Admin</span>;
  if (status === "SUSPENDED") return <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">Suspended by Admin</span>;
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Waiting for Admin approval</span>;
}

function statusBadge(status: string) {
  if (status === "CONNECTED") return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Connected</span>;
  if (status === "FAILED") return <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">Test failed</span>;
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Not tested</span>;
}

export function SellerCouriers() {
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const [prefs, setPrefs] = useState<{ bookingMode: string; serviceType: string; codEnabled: boolean; defaultProvider: string | null; defaultPickupAddressId: string | null }>({ bookingMode: "MANUAL", serviceType: "STANDARD", codEnabled: true, defaultProvider: null, defaultPickupAddressId: null });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [credInputs, setCredInputs] = useState<Record<string, Record<string, string>>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [pickupForm, setPickupForm] = useState<PickupFormState>(EMPTY_PICKUP_FORM);

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      fetch("/api/seller/delivery/courier-accounts", { cache: "no-store" }),
      fetch("/api/seller/delivery/courier-preferences", { cache: "no-store" }),
      fetch("/api/seller/delivery/pickup-addresses", { cache: "no-store" }),
    ]);
    if (a.status === 401) { window.location.assign("/seller/login"); return; }
    const pa = await a.json().catch(() => ({}));
    const pb = await b.json().catch(() => ({}));
    const pc = await c.json().catch(() => ({}));
    if (!a.ok) throw new Error(pa.message || "Unable to load your couriers.");
    setCouriers(pa.couriers ?? []);
    setPrefs(pb.preferences ?? { bookingMode: "MANUAL", serviceType: "STANDARD", codEnabled: true, defaultProvider: null, defaultPickupAddressId: null });
    setPickups(pc.pickups ?? []);
  }, []);

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load your couriers.")).finally(() => setLoading(false));
  }, [load]);

  // Live pickup status/timeline: refresh quietly while the tab is visible.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load().catch(() => undefined);
    }, 20_000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(key: string, run: () => Promise<Response>, okMessage: string) {
    setBusy(key); setError("");
    try {
      const res = await run();
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.message || "That did not work.");
      toast(payload.message ?? okMessage);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    } finally { setBusy(""); }
  }

  const saveCreds = (provider: string) => act(`save-${provider}`, () => fetch("/api/seller/delivery/courier-accounts", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider, label: labels[provider] ?? "", credentials: credInputs[provider] ?? {} }),
  }), "Courier account saved.");

  const testCourier = (provider: string) => act(`test-${provider}`, () => fetch(`/api/seller/delivery/courier-accounts/${provider}/test`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), "Connection works.");

  const removeCourier = (provider: string) => act(`del-${provider}`, () => fetch(`/api/seller/delivery/courier-accounts/${provider}`, { method: "DELETE" }), "Courier disconnected.");

  const makeDefault = (provider: string) => act(`def-${provider}`, () => fetch("/api/seller/delivery/courier-preferences", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ defaultProvider: provider }),
  }), "Default courier updated.");

  const savePrefs = () => act("prefs", () => fetch("/api/seller/delivery/courier-preferences", {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ bookingMode: prefs.bookingMode, serviceType: prefs.serviceType, codEnabled: prefs.codEnabled, defaultPickupAddressId: prefs.defaultPickupAddressId }),
  }), "Courier preferences saved.");

  const addPickup = () => act("pickup-add", () => fetch("/api/seller/delivery/pickup-addresses", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...pickupForm,
      pickupDays: pickupForm.pickupDays.split(",").map((day) => day.trim().toUpperCase()).filter(Boolean),
      pickupType: pickupForm.pickupType || "SHOP",
    }),
  }), "Pickup address saved.").then(() => setPickupForm(EMPTY_PICKUP_FORM));

  const defaultPickup = (id: string) => act(`pickup-def-${id}`, () => fetch(`/api/seller/delivery/pickup-addresses/${id}/default`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), "Default pickup updated.");
  const deletePickup = (id: string) => act(`pickup-del-${id}`, () => fetch(`/api/seller/delivery/pickup-addresses/${id}`, { method: "DELETE" }), "Pickup address removed.");

  if (loading) return <p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading your couriers…</p>;

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700">{error}</p>}

      <section className="rounded-[4px] border border-[#ece4f5] bg-white p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><PlugZap size={17} className="text-brand-600" /> My Courier Partners</h2>
        <p className="mt-1 text-[12px] text-[#535766]">Connect your own courier account. ANAN books with your keys from your pickup address. Your credentials stay encrypted and only your store ever sees them.</p>
        <div className="mt-4 space-y-3">
          {couriers.map((courier) => {
            const account = courier.account;
            const isDefault = prefs.defaultProvider === courier.provider || account?.isDefault;
            return (
              <div key={courier.provider} className="rounded-xl border border-[#ece4f5] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-extrabold text-[#282C3F]">{courier.label}</p>
                  {account ? statusBadge(account.connectionStatus) : <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">Not connected</span>}
                  {account ? approvalBadge(account) : null}
                  {isDefault && <span className="flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700"><Star size={10} /> Default</span>}
                  {!account && courier.platformReady && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">ANAN platform account available</span>}
                </div>
                {account?.lastTestError && <p className="mt-1 text-[11px] text-rose-600">{account.lastTestError}</p>}
                {account && account.approvalStatus !== "APPROVED" ? (
                  <p className="mt-1 text-[11px] leading-5 text-[#535766]">
                    {account.reviewNote
                      ? `Admin note: ${account.reviewNote}`
                      : "The Admin reviews this account before it can book. You can still test the connection."}
                  </p>
                ) : null}
                {PROVIDER_NOTES[courier.provider] && <p className="mt-1.5 text-[11px] leading-relaxed text-[#535766]">{PROVIDER_NOTES[courier.provider]}</p>}
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className={labelClass}>Account name (optional)</span>
                    <input value={labels[courier.provider] ?? account?.label ?? ""} onChange={(e) => setLabels((v) => ({ ...v, [courier.provider]: e.target.value }))} className={fieldClass} placeholder={courier.label} />
                  </label>
                  {courier.requiredFields.map((fieldName) => (
                    <label key={fieldName} className="block">
                      <span className={labelClass}>{fieldLabel(fieldName)}{account?.configuredFields.includes(fieldName) ? " (saved — leave blank to keep)" : ""}</span>
                      {fieldName === "REDX_ENVIRONMENT" ? (
                        <select value={credInputs[courier.provider]?.[fieldName] ?? ""} onChange={(e) => setCredInputs((v) => ({ ...v, [courier.provider]: { ...(v[courier.provider] ?? {}), [fieldName]: e.target.value } }))} className={fieldClass}>
                          <option value="">Platform default</option>
                          <option value="sandbox">Sandbox (test token)</option>
                          <option value="production">Production (live token)</option>
                        </select>
                      ) : (
                        <input type="password" autoComplete="off" value={credInputs[courier.provider]?.[fieldName] ?? ""} onChange={(e) => setCredInputs((v) => ({ ...v, [courier.provider]: { ...(v[courier.provider] ?? {}), [fieldName]: e.target.value } }))} className={fieldClass} placeholder={account?.configuredFields.includes(fieldName) ? "Saved" : "Enter value"} />
                      )}
                      {FIELD_HINTS[fieldName] && <span className="mt-1 block text-[10px] leading-snug text-[#8E99A5]">{FIELD_HINTS[fieldName]}</span>}
                    </label>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy === `save-${courier.provider}`} onClick={() => void saveCreds(courier.provider)} className="h-9 rounded-lg bg-brand-600 px-3 text-[12px] font-bold text-white disabled:opacity-50">{busy === `save-${courier.provider}` ? "Saving…" : account ? "Update account" : "Connect account"}</button>
                  {account && (
                    <>
                      <button type="button" disabled={busy === `test-${courier.provider}`} onClick={() => void testCourier(courier.provider)} className="h-9 rounded-lg border border-[#EAEAEC] px-3 text-[12px] font-bold text-[#5e526d] disabled:opacity-50">{busy === `test-${courier.provider}` ? "Testing…" : "Test connection"}</button>
                      {!isDefault && <button type="button" disabled={busy === `def-${courier.provider}`} onClick={() => void makeDefault(courier.provider)} className="h-9 rounded-lg border border-[#EAEAEC] px-3 text-[12px] font-bold text-[#5e526d] disabled:opacity-50">Make default</button>}
                      <button type="button" disabled={busy === `del-${courier.provider}`} onClick={() => void removeCourier(courier.provider)} className="h-9 rounded-lg border border-rose-200 px-3 text-[12px] font-bold text-rose-700 disabled:opacity-50">Disconnect</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-[4px] border border-[#ece4f5] bg-white p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><MapPin size={17} className="text-brand-600" /> Pickup addresses</h2>
        <p className="mt-1 text-[12px] text-[#535766]">The courier collects parcels from here. Keep a shop, warehouse or home address, and choose the default.</p>
        <div className="mt-3">
          <BangladeshAddressPicker
            value={{
              division: pickupForm.division,
              district: pickupForm.district,
              upazila: pickupForm.upazila,
              postalCode: pickupForm.postalCode,
            }}
            onChange={(patch: GeoPatch) =>
              setPickupForm((v) => ({
                ...v,
                ...(patch.division !== undefined ? { division: patch.division } : {}),
                ...(patch.district !== undefined ? { district: patch.district } : {}),
                ...(patch.upazila !== undefined ? { upazila: patch.upazila } : {}),
                ...(patch.postalCode !== undefined ? { postalCode: patch.postalCode } : {}),
              }))
            }
          />
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(Object.keys(pickupForm) as (keyof PickupFormState)[])
            .filter((key) => !["division", "district", "upazila", "postalCode"].includes(key))
            .map((key) => (
              <label key={key} className="block">
                <span className={labelClass}>{PICKUP_FIELD_LABELS[key]}</span>
                {key === "pickupType" ? (
                  <select value={pickupForm.pickupType} onChange={(e) => setPickupForm((v) => ({ ...v, pickupType: e.target.value }))} className={fieldClass}>
                    {PICKUP_TYPES.map((type) => <option key={type} value={type}>{type.replace(/_/g, " ").toLowerCase()}</option>)}
                  </select>
                ) : (
                  <input value={pickupForm[key]} onChange={(e) => setPickupForm((v) => ({ ...v, [key]: e.target.value }))} className={fieldClass} />
                )}
              </label>
            ))}
        </div>
        <button type="button" disabled={busy === "pickup-add" || !pickupForm.addressLine.trim()} onClick={() => void addPickup()} className="mt-3 h-9 rounded-lg bg-brand-600 px-3 text-[12px] font-bold text-white disabled:opacity-50">{busy === "pickup-add" ? "Saving…" : "Add pickup address"}</button>
        <div className="mt-4 space-y-2">
          {pickups.map((pickup) => (
            <div key={pickup.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[#ece4f5] px-3 py-2.5">
              <p className="min-w-0 flex-1 text-[12.5px] text-[#282C3F]">
                <span className="font-bold">{pickup.label || "Pickup"}</span> · {[pickup.addressLine, pickup.area, pickup.upazila, pickup.district, pickup.division, pickup.postalCode].filter(Boolean).join(", ")}
                {pickup.isDefault && <span className="ml-1 rounded-full bg-brand-50 px-1.5 py-0.5 text-[9px] font-bold text-brand-700">DEFAULT</span>}
                <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${pickup.verificationStatus === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : ["REJECTED", "SUSPENDED", "FLAGGED"].includes(pickup.verificationStatus ?? "") ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
                  {(pickup.verificationStatus ?? "UNVERIFIED").toLowerCase()}
                </span>
                {(pickup.businessName || pickup.pickupType || pickup.pickupDays?.length) ? (
                  <span className="mt-0.5 block text-[11px] text-[#535766]">
                    {[pickup.pickupType?.replace(/_/g, " ").toLowerCase(), pickup.businessName, pickup.pickupDays?.join(", "), pickup.startTime && pickup.endTime ? `${pickup.startTime}–${pickup.endTime}` : null].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
                {pickup.verificationNote ? <span className="mt-0.5 block text-[11px] text-rose-700">Admin note: {pickup.verificationNote}</span> : null}
                {pickup.timeline?.length ? (
                  <span className="mt-1 block text-[10.5px] text-[#8E99A5]">
                    {pickup.timeline.slice(0, 3).map((item) => `${item.action.replace(/_/g, " ").toLowerCase()} (${item.actorRole.toLowerCase()})`).join(" → ")}
                  </span>
                ) : null}
              </p>
              {!pickup.isDefault && <button type="button" disabled={busy === `pickup-def-${pickup.id}`} onClick={() => void defaultPickup(pickup.id)} className="text-[11px] font-bold text-brand-700 underline">Make default</button>}
              <button type="button" disabled={busy === `pickup-del-${pickup.id}`} onClick={() => void deletePickup(pickup.id)} className="text-rose-600" aria-label="Remove pickup address"><Trash2 size={14} /></button>
            </div>
          ))}
          {!pickups.length && <p className="text-[12px] text-[#535766]">No pickup address yet. Add one so the courier knows where to collect.</p>}
        </div>
      </section>

      <section className="rounded-[4px] border border-[#ece4f5] bg-white p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]"><ShieldCheck size={17} className="text-brand-600" /> Courier preferences</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className={labelClass}>Booking</span>
            <select value={prefs.bookingMode} onChange={(e) => setPrefs((v) => ({ ...v, bookingMode: e.target.value }))} className={fieldClass}>
              <option value="MANUAL">Manual — I confirm each booking</option>
              <option value="AUTOMATIC">Automatic — book with my default courier when parcel is ready</option>
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Service type</span>
            <select value={prefs.serviceType} onChange={(e) => setPrefs((v) => ({ ...v, serviceType: e.target.value }))} className={fieldClass}>
              <option value="STANDARD">Standard</option>
              <option value="EXPRESS">Express</option>
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Default pickup</span>
            <select value={prefs.defaultPickupAddressId ?? ""} onChange={(e) => setPrefs((v) => ({ ...v, defaultPickupAddressId: e.target.value || null }))} className={fieldClass}>
              <option value="">Store address</option>
              {pickups.map((pickup) => <option key={pickup.id} value={pickup.id}>{pickup.label || pickup.addressLine}</option>)}
            </select>
          </label>
        </div>
        <label className="mt-3 flex items-center gap-2 text-[12.5px] font-semibold text-[#282C3F]">
          <input type="checkbox" checked={prefs.codEnabled} onChange={(e) => setPrefs((v) => ({ ...v, codEnabled: e.target.checked }))} className="h-4 w-4 accent-brand-600" />
          Cash on delivery orders allowed
        </label>
        <button type="button" disabled={busy === "prefs"} onClick={() => void savePrefs()} className="mt-3 h-9 rounded-lg bg-brand-600 px-3 text-[12px] font-bold text-white disabled:opacity-50">{busy === "prefs" ? "Saving…" : "Save preferences"}</button>
      </section>
    </div>
  );
}
