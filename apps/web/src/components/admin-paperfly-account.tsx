"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, LoaderCircle, PlugZap, RefreshCw } from "lucide-react";
import { toast } from "@/components/toast";
import { confirmAction } from "@/components/confirm-dialog";
import { SubmissionGuard, apiFailure, formatWhen } from "@/lib/courier-permissions-ui";

/**
 * Admin → Delivery management → Courier providers → Paperfly central account.
 *
 * Reads and writes the P3 routes through the Admin proxy. Credentials are sent
 * only on create or on rotation; every reply carries field names, health
 * words and timestamps — never a credential value.
 */

type Account = {
  id: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  hasCredentials: boolean;
  savedFields: string[];
  token: { health: "MISSING" | "UNTESTED" | "OK" | "FAILED" };
  lastTestedAt: string | null;
  lastTestError: string | null;
  createdAt: string;
  updatedAt: string;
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
const EMPTY_FORM = { name: "ANAN Paperfly", PAPERFLY_USERNAME: "", PAPERFLY_PASSWORD: "", PAPERFLY_API_KEY: "" };

function healthTone(health: Account["token"]["health"]) {
  if (health === "OK") return "bg-emerald-50 text-emerald-700";
  if (health === "UNTESTED") return "bg-amber-50 text-amber-800";
  return "bg-rose-50 text-rose-700";
}

export function AdminPaperflyAccount() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [logs, setLogs] = useState<HealthLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [rotating, setRotating] = useState(false);
  const guard = useRef(new SubmissionGuard());
  const account = useMemo(() => accounts[0] ?? null, [accounts]);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/delivery/paperfly/accounts", { cache: "no-store" });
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
      const healthResponse = await fetch(`/api/admin/delivery/paperfly/health?accountId=${encodeURIComponent(id)}`, { cache: "no-store" });
      const healthPayload = await healthResponse.json().catch(() => ({}));
      setLogs((healthPayload as { logs?: HealthLog[] }).logs ?? []);
    } else {
      setLogs([]);
    }
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the Paperfly account.");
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

  async function save() {
    if (!form.PAPERFLY_USERNAME.trim() || !form.PAPERFLY_PASSWORD.trim() || !form.PAPERFLY_API_KEY.trim()) {
      setError("Enter the Paperfly user name, password and key.");
      return;
    }
    const ok = await confirmAction({
      title: rotating ? "Replace the Paperfly credentials" : "Save the central Paperfly account",
      message: "ANAN stores the Paperfly credentials encrypted. They are never shown again. Run a connection test after saving.",
      confirmLabel: rotating ? "Replace credentials" : "Save account",
    });
    if (!ok) return;
    if (!rotating && account) {
      void run(
        "rotate",
        `/api/admin/delivery/paperfly/accounts/${encodeURIComponent(account.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            PAPERFLY_USERNAME: form.PAPERFLY_USERNAME,
            PAPERFLY_PASSWORD: form.PAPERFLY_PASSWORD,
            PAPERFLY_API_KEY: form.PAPERFLY_API_KEY,
          }),
        },
        "Paperfly credentials updated.",
        () => {
          setForm({ ...EMPTY_FORM, name: account.name });
          setRotating(false);
        },
      );
      return;
    }
    void run(
      "create",
      "/api/admin/delivery/paperfly/accounts",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) },
      "Paperfly account saved.",
      () => setForm({ ...EMPTY_FORM, name: form.name }),
    );
  }

  const showForm = !account || rotating;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Courier providers · Paperfly</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]">
            <PlugZap size={20} className="text-brand-600" aria-hidden /> Central Paperfly account
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">
            The ANAN-owned Paperfly merchant account. The user name, password and key stay encrypted and are never returned to
            the browser. A connection test reads the tracking endpoint for a dummy reference and books nothing. Booking still
            uses the resolved seller or server credentials until the booking switch phase.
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
        <div className="space-y-3" role="status" aria-label="Loading the Paperfly account">
          <div className="h-[120px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
          <div className="h-[220px] animate-pulse rounded-[4px] bg-[#ECECEE]" />
          <span className="sr-only">Loading the Paperfly account…</span>
        </div>
      ) : null}

      {!loading && showForm ? (
        <section className={card} aria-labelledby="paperfly-form-title">
          <h2 id="paperfly-form-title" className="text-[15px] font-extrabold text-[#282C3F]">
            {account ? "Replace the Paperfly credentials" : "Add the central account"}
          </h2>
          <p className="mt-1 text-[12px] text-[#535766]">
            {account
              ? "Enter the user name, password and key together. The old credentials are overwritten and the change is audited by field name only."
              : "One central Paperfly account is allowed. The values come from the Paperfly merchant panel."}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {!account ? (
              <label className={`${label} sm:col-span-2`}>
                Account name
                <input className={field} maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
            ) : null}
            <label className={label}>
              Merchant panel user name
              <input className={field} autoComplete="off" value={form.PAPERFLY_USERNAME} onChange={(event) => setForm({ ...form, PAPERFLY_USERNAME: event.target.value })} />
            </label>
            <label className={label}>
              Merchant panel password
              <input className={field} type="password" autoComplete="off" value={form.PAPERFLY_PASSWORD} onChange={(event) => setForm({ ...form, PAPERFLY_PASSWORD: event.target.value })} />
            </label>
            <label className={`${label} sm:col-span-2`}>
              Paperfly key (paperflykey)
              <input className={field} type="password" autoComplete="off" value={form.PAPERFLY_API_KEY} onChange={(event) => setForm({ ...form, PAPERFLY_API_KEY: event.target.value })} />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void save()}
              className="h-10 rounded-[4px] bg-[#D61C4E] px-4 text-[12px] font-extrabold uppercase tracking-[.06em] text-white disabled:opacity-60"
            >
              {busy === "create" || busy === "rotate" ? "Saving…" : account ? "Replace credentials" : "Save account"}
            </button>
            {account ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setRotating(false);
                  setForm(EMPTY_FORM);
                }}
                className="h-10 rounded-[4px] border border-[#EAEAEC] px-4 text-[12px] font-bold text-[#5e526d] disabled:opacity-50"
              >
                Cancel
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {account ? (
        <>
          <section className={card} aria-labelledby="paperfly-account-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="paperfly-account-title" className="text-[15px] font-extrabold text-[#282C3F]">{account.name}</h2>
                <p className="mt-1 text-[11.5px] text-[#535766]">
                  saved fields: {account.savedFields.length ? account.savedFields.join(", ").toLowerCase() : "none"} · {account.isActive ? "active" : "inactive"}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${healthTone(account.token.health)}`}>
                Credentials {account.token.health.toLowerCase()}
              </span>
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
                    `/api/admin/delivery/paperfly/accounts/${encodeURIComponent(account.id)}/test`,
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
                onClick={() => {
                  setForm({ ...EMPTY_FORM, name: account.name });
                  setRotating(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#5e526d] disabled:opacity-50"
              >
                <KeyRound size={13} aria-hidden /> Replace credentials
              </button>
            </div>
          </section>

          <section className={card} aria-labelledby="paperfly-health-title">
            <h2 id="paperfly-health-title" className="text-[15px] font-extrabold text-[#282C3F]">API health</h2>
            <p className="mt-1 text-[12px] text-[#535766]">
              Connection tests. No credential, header or request body is recorded. Paperfly provides no pickup store list or remittance API, so neither screen exists.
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
