"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "@/components/toast";
import { confirmAction } from "@/components/confirm-dialog";
import { SubmissionGuard, apiFailure, formatWhen } from "@/lib/courier-permissions-ui";

/**
 * Admin → Delivery → Location mapping.
 * Binds one ANAN geo unit (district, thana or postcode) to one courier's own
 * IDs. Booking uses only VERIFIED rows of the same provider.
 */

type Mapping = {
  id: string;
  provider: string;
  level: "DISTRICT" | "THANA" | "POSTCODE";
  ananGeoId: number;
  ananName: string;
  providerCityId: number | null;
  providerZoneId: number | null;
  providerAreaId: number | null;
  providerStoreId: string | null;
  providerAreaName: string | null;
  status: string;
  createdAt: string;
};

const PROVIDERS = ["STEADFAST", "PATHAO", "REDX", "CARRYBEE", "PAPERFLY", "ECOURIER"] as const;
const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";
const field =
  "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const label = "block text-[10.5px] font-bold text-[#5e526d]";
const EMPTY = {
  provider: "PATHAO",
  level: "DISTRICT",
  ananGeoId: "",
  providerCityId: "",
  providerZoneId: "",
  providerAreaId: "",
  providerStoreId: "",
  providerAreaName: "",
};

function numberOrNull(value: string): number | null {
  const n = Number(value);
  return value.trim() && Number.isInteger(n) && n > 0 ? n : null;
}

export function AdminLocationMappings() {
  const [rows, setRows] = useState<Mapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const guard = useRef(new SubmissionGuard());

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/delivery/location-mappings", { cache: "no-store" });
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
    setRows((payload as { mappings?: Mapping[] } | null)?.mappings ?? []);
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the mappings.");
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(key: string, path: string, init: RequestInit, okMessage: string, after?: () => void) {
    if (!guard.current.start(key)) return;
    setBusy(key);
    setError("");
    try {
      const response = await fetch(path, init);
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
      after?.();
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "That did not work.";
      setError(message);
      toast(message, "error");
    } finally {
      guard.current.finish(key);
      setBusy("");
    }
  }

  async function create() {
    const geoId = Number(form.ananGeoId);
    if (!Number.isInteger(geoId) || geoId <= 0) {
      setError("Enter the ANAN geo unit ID (district, upazila or postcode row ID).");
      return;
    }
    const ok = await confirmAction({
      title: "Save location mapping",
      message: "Booking will send these provider IDs for this destination. Check every ID against the courier panel first.",
      confirmLabel: "Save mapping",
    });
    if (!ok) return;
    void run(
      "create",
      "/api/admin/delivery/location-mappings",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: form.provider,
          level: form.level,
          ananGeoId: geoId,
          providerCityId: numberOrNull(form.providerCityId),
          providerZoneId: numberOrNull(form.providerZoneId),
          providerAreaId: numberOrNull(form.providerAreaId),
          providerStoreId: form.providerStoreId || null,
          providerAreaName: form.providerAreaName || null,
        }),
      },
      "Location mapping saved.",
      () => setForm({ ...EMPTY, provider: form.provider, level: form.level }),
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Courier providers · Location</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <MapPin size={20} className="text-brand-600" aria-hidden /> Location mapping
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            One verified row maps an ANAN destination (district, thana or postcode) to one courier&apos;s own city, zone, area or
            store IDs. Bookings use the recipient&apos;s most specific mapping first, then the seller&apos;s own IDs for that
            same courier. Another courier&apos;s IDs are never sent.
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
          Your Admin account cannot manage location mappings. Ask an Admin with the platform permission.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          {error}
        </p>
      ) : null}

      <section className={card} aria-labelledby="lm-add-title">
        <h2 id="lm-add-title" className="text-[15px] font-extrabold text-[#282C3F]">Add a mapping</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={label}>
            Courier
            <select className={field} value={form.provider} onChange={(event) => setForm({ ...form, provider: event.target.value })}>
              {PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>{provider}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            Level
            <select className={field} value={form.level} onChange={(event) => setForm({ ...form, level: event.target.value })}>
              <option value="DISTRICT">District</option>
              <option value="THANA">Thana (upazila)</option>
              <option value="POSTCODE">Postcode</option>
            </select>
          </label>
          <label className={label}>
            ANAN geo ID
            <input className={field} inputMode="numeric" value={form.ananGeoId} onChange={(event) => setForm({ ...form, ananGeoId: event.target.value })} />
          </label>
          <label className={label}>
            Provider city ID
            <input className={field} inputMode="numeric" value={form.providerCityId} onChange={(event) => setForm({ ...form, providerCityId: event.target.value })} />
          </label>
          <label className={label}>
            Provider zone ID
            <input className={field} inputMode="numeric" value={form.providerZoneId} onChange={(event) => setForm({ ...form, providerZoneId: event.target.value })} />
          </label>
          <label className={label}>
            Provider area ID
            <input className={field} inputMode="numeric" value={form.providerAreaId} onChange={(event) => setForm({ ...form, providerAreaId: event.target.value })} />
          </label>
          <label className={label}>
            Provider store ID
            <input className={field} value={form.providerStoreId} onChange={(event) => setForm({ ...form, providerStoreId: event.target.value })} />
          </label>
          <label className={label}>
            Provider area name
            <input className={field} value={form.providerAreaName} onChange={(event) => setForm({ ...form, providerAreaName: event.target.value })} />
          </label>
        </div>
        <button
          type="button"
          disabled={busy === "create"}
          onClick={() => void create()}
          className="mt-4 h-10 rounded-[4px] bg-[#D61C4E] px-4 text-[12px] font-extrabold uppercase tracking-[.06em] text-white disabled:opacity-60"
        >
          {busy === "create" ? "Saving…" : "Save mapping"}
        </button>
      </section>

      <section className={card} aria-labelledby="lm-list-title">
        <h2 id="lm-list-title" className="text-[15px] font-extrabold text-[#282C3F]">Saved mappings</h2>
        {loading && !rows.length ? (
          <p className="mt-3 text-[12px] text-[#535766]" role="status">Loading mappings…</p>
        ) : rows.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[12px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-[.08em] text-[#5e526d]">
                  <th className="py-2 pr-3">Courier</th>
                  <th className="py-2 pr-3">Destination</th>
                  <th className="py-2 pr-3">City / Zone / Area</th>
                  <th className="py-2 pr-3">Store</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-[#EAEAEC]">
                    <td className="py-2.5 pr-3 font-bold text-[#282C3F]">{row.provider}</td>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-[#282C3F]">{row.ananName || `#${row.ananGeoId}`}</p>
                      <p className="text-[10.5px] text-[#8E99A5]">{row.level} · ID {row.ananGeoId}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-[11px]">
                      {[row.providerCityId, row.providerZoneId, row.providerAreaId].map((v) => v ?? "—").join(" / ")}
                      {row.providerAreaName ? <span className="block text-[10.5px] text-[#8E99A5]">{row.providerAreaName}</span> : null}
                    </td>
                    <td className="py-2.5 pr-3 text-[11px]">{row.providerStoreId || "—"}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.status === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : "bg-[#F5F5F6] text-[#535766]"}`}>
                        {row.status.toLowerCase()}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void run(
                              `toggle-${row.id}`,
                              `/api/admin/delivery/location-mappings/${encodeURIComponent(row.id)}`,
                              {
                                method: "PATCH",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ status: row.status === "VERIFIED" ? "DISABLED" : "VERIFIED" }),
                              },
                              "Mapping status updated.",
                            )
                          }
                          className="rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[10.5px] font-bold text-[#5e526d] disabled:opacity-50"
                        >
                          {row.status === "VERIFIED" ? "Disable" : "Verify"}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={async () => {
                            const ok = await confirmAction({
                              title: "Remove location mapping",
                              message: "Bookings for this destination will fall back to the seller's own IDs for this courier, or stop if none exist.",
                              confirmLabel: "Remove mapping",
                            });
                            if (!ok) return;
                            void run(
                              `delete-${row.id}`,
                              `/api/admin/delivery/location-mappings/${encodeURIComponent(row.id)}`,
                              { method: "DELETE" },
                              "Location mapping removed.",
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded-[4px] border border-rose-200 px-2 py-1 text-[10.5px] font-bold text-rose-700 disabled:opacity-50"
                        >
                          <Trash2 size={11} aria-hidden /> Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-8 text-center text-[12px] text-[#535766]">
            No mapping yet. Add a verified row for each destination a courier must serve.
          </p>
        )}
        <p className="mt-2 text-[10.5px] text-[#8E99A5]">
          Booking checks saved mappings live on every request, so a change applies to the next booking. Only VERIFIED rows are used.
        </p>
      </section>
    </div>
  );
}
