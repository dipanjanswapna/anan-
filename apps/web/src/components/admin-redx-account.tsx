"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, LoaderCircle, PlugZap, RefreshCw, Store } from "lucide-react";
import { toast } from "@/components/toast";
import { confirmAction } from "@/components/confirm-dialog";
import { SubmissionGuard, apiFailure, formatWhen } from "@/lib/courier-permissions-ui";

/**
 * Admin → Delivery management → Courier providers → RedX central account.
 *
 * Reads and writes the R2 routes through the Admin proxy. The API access token
 * is sent once on create; every reply carries field names, health words,
 * store rows and timestamps — never the token value.
 */

type Account = {
  id: string;
  name: string;
  environment: "production" | "sandbox";
  isActive: boolean;
  isDefault: boolean;
  hasToken: boolean;
  savedFields: string[];
  token: { health: "MISSING" | "UNTESTED" | "OK" | "FAILED" };
  lastTestedAt: string | null;
  lastTestError: string | null;
  storeCount: number;
  createdAt: string;
  updatedAt: string;
};

type StoreRow = {
  id: string;
  storeId: string;
  name: string;
  address: string;
  areaName: string | null;
  areaId: number | null;
  phone: string | null;
  lastSyncedAt: string | null;
};

type HealthLog = {
  id: string;
  action: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  errorCode: string | null;
  message: string | null;
  createdAt: string;
};

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";
const field =
  "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const label = "block text-[10.5px] font-bold text-[#5e526d]";

function tokenTone(health: Account["token"]["health"]) {
  if (health === "OK") return "bg-emerald-50 text-emerald-700";
  if (health === "FAILED") return "bg-rose-50 text-rose-700";
  if (health === "MISSING") return "bg-rose-50 text-rose-700";
  return "bg-amber-50 text-amber-800";
}

export function AdminRedxAccount() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [logs, setLogs] = useState<HealthLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ name: "ANAN RedX", environment: "production", REDX_API_KEY: "" });
  const guard = useRef(new SubmissionGuard());
  const account = useMemo(() => accounts[0] ?? null, [accounts]);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/delivery/redx/accounts", { cache: "no-store" });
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
    const list = (payload as { accounts?: Account[] } | null)?.accounts ?? [];
    setAccounts(list);
    const id = list[0]?.id;
    if (id) {
      const [storesResponse, healthResponse] = await Promise.all([
        fetch(`/api/admin/delivery/redx/stores?accountId=${encodeURIComponent(id)}`, { cache: "no-store" }),
        fetch(`/api/admin/delivery/redx/health?accountId=${encodeURIComponent(id)}`, { cache: "no-store" }),
      ]);
      const storesPayload = await storesResponse.json().catch(() => ({}));
      const healthPayload = await healthResponse.json().catch(() => ({}));
      setStores((storesPayload as { stores?: StoreRow[] }).stores ?? []);
      setLogs((healthPayload as { logs?: HealthLog[] }).logs ?? []);
    } else {
      setStores([]);
      setLogs([]);
    }
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the RedX account.");
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(key: string, path: string, init: RequestInit, okMessage: string) {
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

  async function createAccount() {
    if (!form.REDX_API_KEY.trim()) {
      setError("Enter the RedX API access token.");
      return;
    }
    const confirmed = await confirmAction({
      title: "Save the central RedX account",
      message: "ANAN stores the RedX API access token encrypted. It is never shown again. Run a connection test after saving.",
      confirmLabel: "Save account",
    });
    if (!confirmed) return;
    void run(
      "create",
      "/api/admin/delivery/redx/accounts",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) },
      "RedX account saved.",
    ).then(() => setForm((current) => ({ ...current, REDX_API_KEY: "" })));
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Courier providers · RedX</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <PlugZap size={20} className="text-brand-600" aria-hidden /> Central RedX account
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            The ANAN-owned RedX merchant account. The access token stays encrypted and is never returned to the browser.
            A connection test reads the pickup store list and books nothing. Booking still uses the resolved seller or
            server credentials until the booking switch phase.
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
          Your Admin account cannot manage the central courier account. Ask a Super Admin or an Admin with the platform permission.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-[4px] border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          {error}
        </p>
      ) : null}

      {loading && !accounts.length ? (
        <div className="space-y-3" role="status" aria-label="Loading the RedX account">
          <div className="h-[120px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
          <div className="h-[220px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
          <span className="sr-only">Loading the RedX account…</span>
        </div>
      ) : null}

      {!loading && !account ? (
        <section className={card} aria-labelledby="redx-create-title">
          <h2 id="redx-create-title" className="text-[15px] font-extrabold text-[#282C3F]">Add the central account</h2>
          <p className="mt-1 text-[12px] text-[#535766]">
            One central RedX account is allowed. The token comes from the RedX merchant panel OpenAPI settings.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className={label}>
              Account name
              <input className={field} maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label className={label}>
              Environment
              <select className={field} value={form.environment} onChange={(event) => setForm({ ...form, environment: event.target.value })}>
                <option value="production">Production</option>
                <option value="sandbox">Sandbox</option>
              </select>
            </label>
            <label className={`${label} sm:col-span-2`}>
              API access token
              <input
                className={field}
                type="password"
                autoComplete="off"
                value={form.REDX_API_KEY}
                onChange={(event) => setForm({ ...form, REDX_API_KEY: event.target.value })}
              />
            </label>
          </div>
          <button
            type="button"
            disabled={busy === "create"}
            onClick={() => void createAccount()}
            className="mt-4 h-10 rounded-[4px] bg-[#D61C4E] px-4 text-[12px] font-extrabold uppercase tracking-[.06em] text-white disabled:opacity-60"
          >
            {busy === "create" ? "Saving…" : "Save account"}
          </button>
        </section>
      ) : null}

      {account ? (
        <>
          <section className={card} aria-labelledby="redx-account-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="redx-account-title" className="text-[15px] font-extrabold text-[#282C3F]">{account.name}</h2>
                <p className="mt-1 text-[11.5px] text-[#535766]">
                  {account.environment === "sandbox" ? "Sandbox" : "Production"} · saved fields:{" "}
                  {account.savedFields.length ? account.savedFields.join(", ").toLowerCase() : "none"} · {account.isActive ? "active" : "inactive"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${tokenTone(account.token.health)}`}>
                  Token {account.token.health.toLowerCase()}
                </span>
                <span className="rounded-full bg-[#F5F5F6] px-2.5 py-1 text-[10px] font-bold text-[#535766]">{account.storeCount} stores</span>
              </div>
            </div>

            <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[["Last test", formatWhen(account.lastTestedAt)], ["Updated", formatWhen(account.updatedAt)]].map(([title, value]) => (
                <div key={title} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-2">
                  <dt className="text-[10px] font-bold uppercase tracking-[.06em] text-[#5e526d]">{title}</dt>
                  <dd className="mt-0.5 text-[11.5px] font-semibold text-[#282C3F]">{value}</dd>
                </div>
              ))}
            </dl>

            {account.lastTestError ? (
              <p className="mt-3 flex items-start gap-2 rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] leading-5 text-rose-700">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
                <span>{account.lastTestError}</span>
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() =>
                  void run(
                    "test",
                    `/api/admin/delivery/redx/accounts/${encodeURIComponent(account.id)}/test`,
                    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
                    "Connection works.",
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#282C3F] px-3 text-[11.5px] font-bold text-white disabled:opacity-50"
              >
                {busy === "test" ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <CheckCircle2 size={13} aria-hidden />}
                Test connection
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() =>
                  void run(
                    "sync",
                    `/api/admin/delivery/redx/accounts/${encodeURIComponent(account.id)}/stores/sync`,
                    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
                    "Store list synced.",
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#5e526d] disabled:opacity-50"
              >
                {busy === "sync" ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Store size={13} aria-hidden />}
                Sync pickup stores
              </button>
            </div>
          </section>

          <section className={card} aria-labelledby="redx-stores-title">
            <h2 id="redx-stores-title" className="flex items-center gap-2 text-[15px] font-extrabold text-[#282C3F]">
              <Store size={16} className="text-brand-600" aria-hidden /> Pickup stores
            </h2>
            <p className="mt-1 text-[12px] text-[#535766]">
              Rows come from RedX `GET /pickup/stores` only. ANAN never invents a RedX store.
            </p>
            {stores.length ? (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-[12px]">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-[.08em] text-[#5e526d]">
                      <th className="py-2 pr-3">Store</th>
                      <th className="py-2 pr-3">Store ID</th>
                      <th className="py-2 pr-3">Area</th>
                      <th className="py-2 pr-3">Phone</th>
                      <th className="py-2">Synced</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stores.map((store) => (
                      <tr key={store.id} className="border-t border-[#EAEAEC]">
                        <td className="py-2.5 pr-3">
                          <p className="font-extrabold text-[#282C3F]">{store.name}</p>
                          <p className="text-[10.5px] text-[#8E99A5]">{store.address || "No address"}</p>
                        </td>
                        <td className="py-2.5 pr-3 text-[11px]">{store.storeId || "—"}</td>
                        <td className="py-2.5 pr-3 text-[11px] text-[#535766]">
                          {store.areaName ? `${store.areaName}${store.areaId ? ` (#${store.areaId})` : ""}` : store.areaId ? `#${store.areaId}` : "—"}
                        </td>
                        <td className="py-2.5 pr-3 text-[11px] text-[#535766]">{store.phone || "—"}</td>
                        <td className="py-2.5 text-[11px] text-[#535766]">{formatWhen(store.lastSyncedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-8 text-center text-[12px] text-[#535766]">
                No store yet. Run “Sync pickup stores” after the connection test passes.
              </p>
            )}
          </section>

          <section className={card} aria-labelledby="redx-health-title">
            <h2 id="redx-health-title" className="text-[15px] font-extrabold text-[#282C3F]">API health</h2>
            <p className="mt-1 text-[12px] text-[#535766]">
              Connection tests and store syncs. No token, header or request body is recorded.
            </p>
            {logs.length ? (
              <ul className="mt-3 divide-y divide-[#EAEAEC] text-[11.5px]">
                {logs.map((log) => (
                  <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="font-bold text-[#282C3F]">{log.action.toLowerCase().replace(/_/g, " ")}</span>
                    <span className={log.ok ? "text-emerald-700" : "text-rose-700"}>
                      {log.ok ? "ok" : log.errorCode ?? "failed"}
                      {log.statusCode ? ` · HTTP ${log.statusCode}` : ""}
                      {log.latencyMs != null ? ` · ${log.latencyMs} ms` : ""}
                    </span>
                    <span className="text-[10.5px] text-[#8E99A5]">{formatWhen(log.createdAt)}</span>
                    {log.message ? <span className="w-full text-[10.5px] text-[#8E99A5]">{log.message}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[11.5px] text-[#535766]">No provider call recorded yet.</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
