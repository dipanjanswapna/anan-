"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, LoaderCircle, RefreshCw, ShieldCheck, SlidersHorizontal, Truck } from "lucide-react";
import { toast } from "@/components/toast";
import { confirmAction } from "@/components/confirm-dialog";
import {
  PRIMARY_SWITCHES,
  SUPPORTING_SWITCHES,
  SubmissionGuard,
  apiFailure,
  formatWhen,
  parsePermissionsPayload,
  providerLabel,
  providerSwitchWarning,
  switchWarning,
  PROVIDER_LABELS,
  type GlobalPermissionView,
  type PermissionsPayload,
  type ProviderPermissionRow,
  type SellerPermissionOverride,
} from "@/lib/courier-permissions-ui";

/**
 * Admin → Delivery management → Courier permissions.
 *
 * Reads `GET /api/admin/delivery/permissions` through the Admin proxy and
 * writes `PATCH /api/admin/delivery/permissions/global` and
 * `PATCH /api/admin/delivery/permissions/providers/:provider`. Every switch
 * opens a confirmation first; the server decides the permission, this page
 * only shows the answer. No key, token or credential value is read or shown.
 */

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";
const switchBase =
  "relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-50";

function Switch({
  checked,
  busy,
  label,
  onChange,
}: {
  checked: boolean;
  busy: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!checked)}
      className={`${switchBase} ${checked ? "bg-emerald-500" : "bg-[#d8d2e2]"}`}
    >
      <span
        aria-hidden
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-label="Loading courier permissions" role="status">
      <div className="h-[104px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
      <div className="grid gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-[132px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
        ))}
      </div>
      <div className="h-[260px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
      <span className="sr-only">Loading courier permissions…</span>
    </div>
  );
}

export function AdminCourierPermissions() {
  const [data, setData] = useState<PermissionsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState("");
  const guard = useRef(new SubmissionGuard());

  // Seller override form state.
  const [sellerIdInput, setSellerIdInput] = useState("");
  const [sellerAllowOwn, setSellerAllowOwn] = useState<"inherit" | "allow" | "deny">("inherit");
  const [sellerAllowCentral, setSellerAllowCentral] = useState<"inherit" | "allow" | "deny">("inherit");
  const [sellerProviders, setSellerProviders] = useState<string[]>([]);
  const [sellerLimit, setSellerLimit] = useState("");
  const [sellerNote, setSellerNote] = useState("");
  const [editingSeller, setEditingSeller] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/delivery/permissions", { cache: "no-store" });
    const payload = await response.json().catch(() => null);
    if (response.status === 401) {
      window.location.assign("/admin/login");
      return;
    }
    if (!response.ok) {
      const failure = apiFailure(response.status, payload);
      setForbidden(failure.kind === "forbidden");
      throw new Error(failure.message);
    }
    setForbidden(false);
    setData(parsePermissionsPayload(payload));
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load courier permissions.");
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function request(key: string, run: () => Promise<Response>, okMessage: string) {
    // A second click on the same switch while its request is open is refused
    // before it reaches the network.
    if (!guard.current.start(key)) return;
    setBusy(key);
    setError("");
    try {
      const response = await run();
      const payload = await response.json().catch(() => null);
      if (response.status === 401) {
        window.location.assign("/admin/login");
        return;
      }
      if (!response.ok) {
        const failure = apiFailure(response.status, payload);
        setForbidden(failure.kind === "forbidden");
        throw new Error(failure.message);
      }
      toast((payload as { message?: string } | null)?.message ?? okMessage);
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The change was not saved.";
      setError(message);
      toast(message, "error");
    } finally {
      guard.current.finish(key);
      setBusy("");
    }
  }

  async function changeGlobal(key: keyof GlobalPermissionView, next: boolean) {
    const meta = [...PRIMARY_SWITCHES, ...SUPPORTING_SWITCHES].find((item) => item.key === key);
    if (!meta) return;
    const warning = switchWarning(meta, next);
    const confirmed = await confirmAction({
      title: warning.title,
      message: warning.message,
      confirmLabel: next ? "Turn on" : "Turn off",
      danger: warning.danger,
    });
    if (!confirmed) return;
    void request(`global:${key}`, () =>
      fetch("/api/admin/delivery/permissions/global", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ [key]: next }),
      }),
      "Global delivery permission saved.",
    );
  }

  async function changeProvider(row: ProviderPermissionRow, next: boolean) {
    const label = providerLabel(row.provider);
    const warning = providerSwitchWarning(label, next);
    const confirmed = await confirmAction({
      title: warning.title,
      message: warning.message,
      confirmLabel: next ? "Allow" : "Stop",
      danger: warning.danger,
    });
    if (!confirmed) return;
    void request(`provider:${row.provider}`, () =>
      fetch(`/api/admin/delivery/permissions/providers/${encodeURIComponent(row.provider)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ allowSellerOwnCredentials: next }),
      }),
      `${label} permission saved.`,
    );
  }

  function resetSellerForm() {
    setSellerIdInput("");
    setSellerAllowOwn("inherit");
    setSellerAllowCentral("inherit");
    setSellerProviders([]);
    setSellerLimit("");
    setSellerNote("");
    setEditingSeller(null);
  }

  function loadSellerOverride(row: SellerPermissionOverride) {
    setEditingSeller(row.sellerId);
    setSellerIdInput(row.sellerId);
    setSellerAllowOwn(row.allowOwnCredentials === true ? "allow" : row.allowOwnCredentials === false ? "deny" : "inherit");
    setSellerAllowCentral(row.allowCentralFallback === true ? "allow" : row.allowCentralFallback === false ? "deny" : "inherit");
    setSellerProviders(row.allowedProviders);
    setSellerLimit(row.dailyShipmentLimit === null ? "" : String(row.dailyShipmentLimit));
    setSellerNote(row.note ?? "");
  }

  async function saveSellerOverride() {
    const sellerId = sellerIdInput.trim();
    if (!sellerId) {
      toast("Enter a seller id.", "error");
      return;
    }
    const key = `seller:${sellerId}`;
    if (!guard.current.start(key)) return;
    setBusy(key);
    setError("");
    const limitNumber = sellerLimit.trim() === "" ? null : Number(sellerLimit);
    if (limitNumber !== null && (!Number.isInteger(limitNumber) || limitNumber < 0 || limitNumber > 100000)) {
      toast("Daily shipment limit must be a whole number between 0 and 100000.", "error");
      guard.current.finish(key);
      setBusy("");
      return;
    }
    try {
      const response = await fetch(`/api/admin/delivery/permissions/sellers/${encodeURIComponent(sellerId)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          allowOwnCredentials: sellerAllowOwn === "inherit" ? null : sellerAllowOwn === "allow",
          allowCentralFallback: sellerAllowCentral === "inherit" ? null : sellerAllowCentral === "allow",
          allowedProviders: sellerProviders,
          dailyShipmentLimit: limitNumber,
          note: sellerNote.trim() || null,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 401) {
        window.location.assign("/admin/login");
        return;
      }
      if (!response.ok) {
        const failure = apiFailure(response.status, payload);
        throw new Error(failure.message);
      }
      toast((payload as { message?: string } | null)?.message ?? "Seller override saved.");
      resetSellerForm();
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The override was not saved.";
      setError(message);
      toast(message, "error");
    } finally {
      guard.current.finish(key);
      setBusy("");
    }
  }

  async function clearSellerOverride(sellerId: string) {
    const confirmed = await confirmAction({
      title: "Remove seller override",
      message: "This seller will follow the global delivery permission again.",
      confirmLabel: "Remove",
      danger: false,
    });
    if (!confirmed) return;
    const key = `seller-clear:${sellerId}`;
    if (!guard.current.start(key)) return;
    setBusy(key);
    setError("");
    try {
      const response = await fetch(`/api/admin/delivery/permissions/sellers/${encodeURIComponent(sellerId)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          allowOwnCredentials: null,
          allowCentralFallback: null,
          allowedProviders: [],
          dailyShipmentLimit: null,
          note: null,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 401) {
        window.location.assign("/admin/login");
        return;
      }
      if (!response.ok) {
        const failure = apiFailure(response.status, payload);
        throw new Error(failure.message);
      }
      toast("Seller override removed.");
      if (editingSeller === sellerId) resetSellerForm();
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The override was not removed.";
      setError(message);
      toast(message, "error");
    } finally {
      guard.current.finish(key);
      setBusy("");
    }
  }

  const globalOn = data?.global;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Delivery management</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <SlidersHorizontal size={20} className="text-brand-600" aria-hidden /> Courier permissions
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            Control who may use seller-owned courier credentials, whether Admin approval is needed, and whether the ANAN
            central account can take a booking when a seller has no usable account of their own. Changes apply to new
            bookings at once. Parcels already booked keep tracking with the account they used.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading || Boolean(busy)}
          className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#5e526d] disabled:opacity-50"
        >
          <RefreshCw size={13} aria-hidden /> Refresh
        </button>
      </header>

      {forbidden ? (
        <p role="alert" className="rounded-[4px] border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-5 text-amber-900">
          Your Admin account cannot change delivery permissions. Ask a Super Admin or an Admin with the platform
          permission to make this change.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          {error}
        </p>
      ) : null}

      {!data && loading ? <Skeleton /> : null}

      {data && globalOn ? (
        <>
          <section className={card} aria-labelledby="permission-status-title">
            <div className="flex items-center justify-between gap-2">
              <h2 id="permission-status-title" className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]">
                <ShieldCheck size={17} className="text-brand-600" aria-hidden /> Permission status
              </h2>
            </div>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Seller-owned credentials", globalOn.allowSellerOwnCredentials ? "Allowed" : "Off", globalOn.allowSellerOwnCredentials],
                ["Admin approval", globalOn.requireAdminApproval ? "Required" : "Not required", !globalOn.requireAdminApproval],
                ["Central account fallback", globalOn.allowCentralFallback ? "On" : "Off", globalOn.allowCentralFallback],
                [
                  "Providers open to sellers",
                  `${data.providers.filter((row) => row.allowSellerOwnCredentials).length} of ${data.providers.length}`,
                  null,
                ],
              ].map(([title, value, good]) => (
                <div key={String(title)} className="rounded-[4px] border border-[#EAEAEC] bg-[#fcfbfe] px-3 py-2.5">
                  <dt className="text-[10.5px] font-bold text-[#5e526d]">{title}</dt>
                  <dd
                    className={`mt-0.5 text-[14px] font-extrabold ${
                      good === null ? "text-[#282C3F]" : good ? "text-emerald-700" : "text-amber-800"
                    }`}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[11px] text-[#5e526d]">
              Last updated: <b>{formatWhen(data.globalUpdatedAt)}</b>
              {data.globalUpdatedByName ? <> · by {data.globalUpdatedByName}</> : null}
              {data.globalNote ? <> · Note: {data.globalNote}</> : null}
            </p>
          </section>

          {!globalOn.allowSellerOwnCredentials && data.providers.some((row) => row.allowSellerOwnCredentials) ? (
            <p className="flex items-start gap-2 rounded-[4px] border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] leading-5 text-amber-900">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
              One or more providers are allowed, but the global seller-owned credential switch is off. No seller can book
              with their own account until the global switch is on.
            </p>
          ) : null}

          <section className={card} aria-labelledby="global-controls-title">
            <h2 id="global-controls-title" className="text-[15px] font-extrabold text-[#282C3F]">Global controls</h2>
            <p className="mt-1 text-[12px] text-[#535766]">
              A switch changes new work at once. Old shipments are never rebooked or re-owned.
            </p>
            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              {PRIMARY_SWITCHES.map((meta) => {
                const checked = globalOn[meta.key];
                const key = `global:${meta.key}`;
                return (
                  <div
                    key={meta.key}
                    className={`flex flex-col rounded-[4px] border p-3.5 ${
                      checked ? "border-emerald-200 bg-emerald-50/40" : "border-[#EAEAEC] bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[13px] font-extrabold text-[#282C3F]">{meta.label}</h3>
                      <Switch
                        checked={checked}
                        busy={busy === key}
                        label={`${meta.label}: ${checked ? "on" : "off"}`}
                        onChange={(next) => void changeGlobal(meta.key, next)}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] leading-5 text-[#535766]">{meta.help}</p>
                    <p className={`mt-2 text-[10px] font-bold uppercase tracking-[.1em] ${checked ? "text-emerald-700" : "text-[#5F636E]"}`}>
                      {busy === key ? "Saving…" : checked ? "On" : "Off"}
                    </p>
                  </div>
                );
              })}
            </div>

            <h3 className="mt-5 text-[12px] font-extrabold uppercase tracking-[.1em] text-[#5e526d]">Supporting rules</h3>
            <div className="mt-2 divide-y divide-[#EAEAEC] rounded-[4px] border border-[#EAEAEC]">
              {SUPPORTING_SWITCHES.map((meta) => {
                const checked = globalOn[meta.key];
                const key = `global:${meta.key}`;
                return (
                  <div key={meta.key} className="flex items-start justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold text-[#282C3F]">{meta.label}</p>
                      <p className="mt-0.5 text-[11px] leading-5 text-[#535766]">{meta.help}</p>
                    </div>
                    <Switch
                      checked={checked}
                      busy={busy === key}
                      label={`${meta.label}: ${checked ? "on" : "off"}`}
                      onChange={(next) => void changeGlobal(meta.key, next)}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <section className={card} aria-labelledby="provider-controls-title">
            <h2 id="provider-controls-title" className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]">
              <Truck size={16} className="text-brand-600" aria-hidden /> Provider-wise controls
            </h2>
            <p className="mt-1 text-[12px] text-[#535766]">
              Allow or stop seller-owned accounts one courier at a time. The global switch must also be on for a seller
              account to book.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[12px]">
                <thead>
                  <tr className="text-[10.5px] uppercase tracking-[.08em] text-[#5e526d]">
                    <th className="py-2 pr-3">Courier</th>
                    <th className="py-2 pr-3">Seller-owned accounts</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Last updated</th>
                  </tr>
                </thead>
                <tbody>
                  {data.providers.map((row) => {
                    const key = `provider:${row.provider}`;
                    const label = providerLabel(row.provider);
                    const on = row.allowSellerOwnCredentials;
                    return (
                      <tr key={row.provider} className="border-t border-[#EAEAEC] align-middle">
                        <td className="py-2.5 pr-3 font-extrabold text-[#282C3F]">{label}</td>
                        <td className="py-2.5 pr-3">
                          <Switch
                            checked={on}
                            busy={busy === key}
                            label={`Seller-owned ${label} accounts: ${on ? "allowed" : "stopped"}`}
                            onChange={(next) => void changeProvider(row, next)}
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              on
                                ? globalOn.allowSellerOwnCredentials
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-800"
                                : "bg-[#F5F5F6] text-[#535766]"
                            }`}
                          >
                            {busy === key ? (
                              <LoaderCircle size={10} className="animate-spin" aria-hidden />
                            ) : on && globalOn.allowSellerOwnCredentials ? (
                              <Check size={10} aria-hidden />
                            ) : null}
                            {on
                              ? globalOn.allowSellerOwnCredentials
                                ? "Allowed"
                                : "Blocked by global switch"
                              : "Stopped"}
                          </span>
                        </td>
                        <td className="py-2.5 text-[11px] text-[#535766]">
                          {formatWhen(row.updatedAt)}
                          {row.updatedByName ? ` · ${row.updatedByName}` : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!data.providers.length ? (
              <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-6 text-center text-[12px] text-[#535766]">
                No courier provider rows yet. Run the permission migration, then reload this page.
              </p>
            ) : null}
          </section>

          <section className={card} aria-labelledby="seller-overrides-title">
            <h2 id="seller-overrides-title" className="text-[15px] font-extrabold text-[#282C3F]">Seller overrides</h2>
            <p className="mt-1 text-[12px] text-[#535766]">
              Override the global policy for one seller. Leave a field on "Follow global" to keep the global value. Removing
              an override makes the seller follow the global policy again.
            </p>

            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <label className="block text-[11px] font-bold text-[#5e526d]">
                Seller id
                <input
                  value={sellerIdInput}
                  onChange={(event) => setSellerIdInput(event.target.value)}
                  placeholder="seller_…"
                  className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px] font-normal text-[#282C3F]"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#5e526d]">
                Daily shipment limit
                <input
                  value={sellerLimit}
                  onChange={(event) => setSellerLimit(event.target.value)}
                  placeholder="Follow global"
                  inputMode="numeric"
                  className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px] font-normal text-[#282C3F]"
                />
              </label>
              <label className="block text-[11px] font-bold text-[#5e526d]">
                Seller-owned credentials
                <select
                  value={sellerAllowOwn}
                  onChange={(event) => setSellerAllowOwn(event.target.value as "inherit" | "allow" | "deny")}
                  className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px] font-normal text-[#282C3F]"
                >
                  <option value="inherit">Follow global</option>
                  <option value="allow">Allow</option>
                  <option value="deny">Deny</option>
                </select>
              </label>
              <label className="block text-[11px] font-bold text-[#5e526d]">
                Central account fallback
                <select
                  value={sellerAllowCentral}
                  onChange={(event) => setSellerAllowCentral(event.target.value as "inherit" | "allow" | "deny")}
                  className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px] font-normal text-[#282C3F]"
                >
                  <option value="inherit">Follow global</option>
                  <option value="allow">Allow</option>
                  <option value="deny">Deny</option>
                </select>
              </label>
            </div>

            <div className="mt-3">
              <p className="text-[11px] font-bold text-[#5e526d]">Allowed providers (empty follows global)</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {Object.keys(PROVIDER_LABELS).map((provider) => {
                  const checked = sellerProviders.includes(provider);
                  return (
                    <button
                      key={provider}
                      type="button"
                      onClick={() =>
                        setSellerProviders((current) =>
                          checked ? current.filter((value) => value !== provider) : [...current, provider],
                        )
                      }
                      className={`rounded-full border px-3 py-1 text-[11px] font-bold ${
                        checked ? "border-brand-600 bg-brand-50 text-brand-700" : "border-[#EAEAEC] bg-white text-[#535766]"
                      }`}
                    >
                      {PROVIDER_LABELS[provider]}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="mt-3 block text-[11px] font-bold text-[#5e526d]">
              Note
              <textarea
                value={sellerNote}
                onChange={(event) => setSellerNote(event.target.value)}
                rows={2}
                maxLength={500}
                className="mt-1 block w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px] font-normal text-[#282C3F]"
              />
            </label>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busy) || !sellerIdInput.trim()}
                onClick={() => void saveSellerOverride()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 text-[11px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50"
              >
                {busy === `seller:${sellerIdInput.trim()}` ? "Saving…" : editingSeller ? "Update override" : "Save override"}
              </button>
              <button
                type="button"
                onClick={resetSellerForm}
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-4 text-[11px] font-bold uppercase tracking-[.06em] text-[#5e526d]"
              >
                Clear form
              </button>
            </div>

            <div className="mt-5">
              <h3 className="text-[12px] font-extrabold uppercase tracking-[.1em] text-[#5e526d]">
                Existing overrides ({data.sellerOverrides.length})
              </h3>
              {data.sellerOverrides.length === 0 ? (
                <p className="mt-2 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-6 text-center text-[12px] text-[#535766]">
                  No seller overrides yet.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-[12px]">
                    <thead>
                      <tr className="text-[10.5px] uppercase tracking-[.08em] text-[#5e526d]">
                        <th className="py-2 pr-3">Seller</th>
                        <th className="py-2 pr-3">Own credentials</th>
                        <th className="py-2 pr-3">Central fallback</th>
                        <th className="py-2 pr-3">Providers</th>
                        <th className="py-2 pr-3">Daily limit</th>
                        <th className="py-2 pr-3">Updated</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sellerOverrides.map((row) => (
                        <tr key={row.sellerId} className="border-t border-[#EAEAEC] align-middle">
                          <td className="py-2.5 pr-3">
                            <p className="font-extrabold text-[#282C3F]">{row.storeName || row.sellerId}</p>
                            <p className="text-[10.5px] text-[#535766]">{row.sellerStatus ?? "—"}</p>
                          </td>
                          <td className="py-2.5 pr-3">{row.allowOwnCredentials === null ? "Follow global" : row.allowOwnCredentials ? "Allow" : "Deny"}</td>
                          <td className="py-2.5 pr-3">{row.allowCentralFallback === null ? "Follow global" : row.allowCentralFallback ? "Allow" : "Deny"}</td>
                          <td className="py-2.5 pr-3">{row.allowedProviders.length ? row.allowedProviders.join(", ") : "All"}</td>
                          <td className="py-2.5 pr-3">{row.dailyShipmentLimit === null ? "—" : row.dailyShipmentLimit}</td>
                          <td className="py-2.5 pr-3 text-[11px] text-[#535766]">{formatWhen(row.updatedAt)}</td>
                          <td className="py-2.5">
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => loadSellerOverride(row)}
                                className="text-[11px] font-bold text-brand-600"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(busy)}
                                onClick={() => void clearSellerOverride(row.sellerId)}
                                className="text-[11px] font-bold text-rose-600 disabled:opacity-50"
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
