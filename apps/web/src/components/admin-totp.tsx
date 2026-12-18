"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertCircle, KeyRound, LoaderCircle, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "@/components/toast";
import { confirmAction } from "@/components/confirm-dialog";
import { TotpSetupDetails } from "@/components/totp-setup-details";

type TotpStatus = {
  enrolled: boolean;
  enabled: boolean;
  enrolledAt: string | null;
  recoveryCodesRemaining: number;
  hasPassword: boolean;
  mfaMandatory: boolean;
  roleLabel: string;
  policyReason: string;
  canDisable: boolean;
};

const fieldClass =
  "h-11 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[13.5px] text-[#282C3F] outline-none transition placeholder:text-[#5F636E] focus:border-[#FF3F6C] focus:ring-2 focus:ring-[#FFF0F4]";
const labelClass = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]";
const alertClass =
  "rounded-[4px] border border-[#FFD4C7] bg-[#FFF6F3] px-3.5 py-2.5 text-[11.5px] leading-5 text-[#FF5722]";

async function call(path: string, body?: Record<string, unknown>) {
  const response = await fetch(`/api/admin/totp/${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { message?: string }).message || "Something went wrong. Try again.");
  return data as Record<string, unknown>;
}

/**
 * Two-step sign-in (TOTP) for the signed-in administrator.
 *
 * Enrolment is two steps on purpose: begin shows the secret and the
 * otpauth link; confirm turns it on only after the first correct code, and
 * shows the recovery codes once. Turning it off or issuing new recovery
 * codes needs the password plus a current code, and every change signs out
 * the other sessions.
 */
export function AdminTotp() {
  const [status, setStatus] = useState<TotpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await call("status");
      setStatus(data as unknown as TotpStatus);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load two-step sign-in status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function clearForms() {
    setPassword("");
    setCode("");
  }

  async function begin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await call("begin", { password });
      setSecret(String(data.secret ?? ""));
      setUri(String(data.otpauthUri ?? ""));
      clearForms();
      toast("Setup started. Add the secret to your authenticator app, then confirm below.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start setup.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await call("confirm", { password, code: code.replace(/\D/g, "").slice(0, 6) });
      setRecoveryCodes(Array.isArray(data.recoveryCodes) ? (data.recoveryCodes as string[]) : []);
      setSecret(null);
      setUri(null);
      clearForms();
      await load();
      toast("Two-step sign-in is on.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not confirm setup.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (status?.hasPassword && !password) {
      setError("Enter your password to turn two-step sign-in off.");
      return;
    }
    if (!(await confirmAction({
      title: "Turn off two-step sign-in?",
      message: "Your account will go back to password-only sign-in until you enrol again.",
      confirmLabel: "Turn off",
    }))) return;
    setBusy(true);
    setError("");
    try {
      await call("disable", { password, code: code.trim() });
      clearForms();
      setRecoveryCodes([]);
      await load();
      toast("Two-step sign-in is off.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not turn it off.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(event: FormEvent) {
    event.preventDefault();
    if (!(await confirmAction({
      title: "Issue new recovery codes?",
      message: "The old recovery codes will stop working straight away.",
      confirmLabel: "Issue new codes",
    }))) return;
    setBusy(true);
    setError("");
    try {
      const data = await call("recovery-codes/regenerate", { password, code: code.replace(/\D/g, "").slice(0, 6) });
      setRecoveryCodes(Array.isArray(data.recoveryCodes) ? (data.recoveryCodes as string[]) : []);
      clearForms();
      await load();
      toast("New recovery codes issued.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not issue new recovery codes.");
    } finally {
      setBusy(false);
    }
  }

  const enabled = Boolean(status?.enabled);
  const enrolling = Boolean(secret) && !enabled;
  const mandatory = Boolean(status?.mfaMandatory);
  const canDisable = Boolean(status?.canDisable);

  return (
    <div className="min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
          <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">
            Two-step sign-in
          </h1>
          <p className="mt-1 text-sm text-[#535766]">
            An authenticator app code after your password. Recovery codes cover a lost phone. Your account policy: {status?.roleLabel ?? "—"}.
          </p>
          {status ? (
            <p className={`mt-3 rounded-[4px] border px-3.5 py-2.5 text-[11.5px] leading-5 ${mandatory ? "border-[#FFD4C7] bg-[#FFF6F3] text-[#FF5722]" : "border-[#EAEAEC] bg-[#F5F5F6] text-[#535766]"}`}>
              {mandatory
                ? `Two-factor authentication is mandatory for ${status.roleLabel} accounts and cannot be turned off. ${status.policyReason}`
                : `Two-factor authentication is optional for ${status.roleLabel} accounts. You may turn it on or off here. ${status.policyReason}`}
            </p>
          ) : null}
        </div>
        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      {error ? (
        <p role="alert" className={`mt-5 ${alertClass}`}>
          <AlertCircle size={14} className="mr-1.5 inline" aria-hidden />
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="py-20 text-center text-sm text-[#535766]">Loading…</p>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
            <div className="flex items-center gap-2">
              {enabled ? (
                <ShieldCheck size={18} className="text-emerald-600" aria-hidden />
              ) : (
                <ShieldOff size={18} className="text-[#5F636E]" aria-hidden />
              )}
              <h2 className="text-sm font-extrabold text-[#282C3F]">
                {enabled ? "Two-step sign-in is on" : "Two-step sign-in is off"}
              </h2>
            </div>
            {enabled ? (
              <p className="mt-2 text-[12px] leading-5 text-[#535766]">
                On since {status?.enrolledAt ? new Date(status.enrolledAt).toLocaleString("en-BD", { dateStyle: "medium", timeStyle: "short" }) : "—"}.
                {" "}
                {status?.recoveryCodesRemaining ?? 0} recovery code(s) left. Each change here signs out your other sessions.
              </p>
            ) : (
              <p className="mt-2 text-[12px] leading-5 text-[#535766]">
                Turn it on so a stolen password alone cannot open the admin console. Until you confirm a code, sign-in
                keeps using your verified mobile number.
              </p>
            )}

            {!enabled && !enrolling ? (
              <form onSubmit={begin} className="mt-4 space-y-3">
                <div>
                  <label className={labelClass} htmlFor="totp-password">Your password</label>
                  <input
                    id="totp-password"
                    type="password"
                    autoComplete="current-password"
                    className={fieldClass}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    maxLength={256}
                    required
                  />
                </div>
                <button type="submit" disabled={busy} className="cta-primary h-11 w-full">
                  {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <KeyRound size={16} aria-hidden />}
                  {busy ? "Starting…" : "Start setup"}
                </button>
              </form>
            ) : null}

            {enrolling ? (
              <div className="mt-4 space-y-3">
                <TotpSetupDetails secret={secret ?? ""} uri={uri ?? ""} />
                <form onSubmit={confirm} className="space-y-3">
                  <div>
                    <label className={labelClass} htmlFor="totp-password-confirm">Your password</label>
                    <input
                      id="totp-password-confirm"
                      type="password"
                      autoComplete="current-password"
                      className={fieldClass}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      maxLength={256}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="totp-code-confirm">6-digit code from the app</label>
                    <input
                      id="totp-code-confirm"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      className={fieldClass}
                      value={code}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="123456"
                      maxLength={6}
                      required
                    />
                  </div>
                  <button type="submit" disabled={busy} className="cta-primary h-11 w-full">
                    {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <ShieldCheck size={16} aria-hidden />}
                    {busy ? "Confirming…" : "Confirm and turn on"}
                  </button>
                </form>
              </div>
            ) : null}

            {enabled ? (
              <form onSubmit={regenerate} className="mt-4 space-y-3">
                <div>
                  <label className={labelClass} htmlFor="totp-password-change">Your password</label>
                  <input
                    id="totp-password-change"
                    type="password"
                    autoComplete="current-password"
                    className={fieldClass}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    maxLength={256}
                    required
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="totp-code-change">Current 6-digit code</label>
                  <input
                    id="totp-code-change"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className={fieldClass}
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 9))}
                    placeholder="123456"
                    maxLength={9}
                    required
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className="cta-primary h-11 flex-1">
                    {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <RefreshCw size={16} aria-hidden />}
                    New recovery codes
                  </button>
                  {canDisable ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void disable()}
                      className="inline-flex h-11 items-center gap-1.5 rounded-[4px] border border-[#FFD4C7] bg-white px-3 text-[12px] font-bold text-[#FF5722]"
                    >
                      <ShieldOff size={14} aria-hidden /> Turn off
                    </button>
                  ) : (
                    <p className="text-[11px] leading-4 text-[#5F636E]">
                      Turn off is disabled by policy for {status?.roleLabel ?? "this account"}.
                    </p>
                  )}
                </div>
                <p className="text-[11px] leading-4 text-[#5F636E]">
                  To turn off, enter your password above and a current code (or an unused recovery code), then press Turn off.
                </p>
              </form>
            ) : null}
          </section>

          <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
            <h2 className="text-sm font-extrabold text-[#282C3F]">Recovery codes</h2>
            {recoveryCodes.length ? (
              <>
                <p className="mt-2 text-[12px] leading-5 text-[#535766]">
                  Save these now. They are shown once, each works once, and there is no way to see them again.
                </p>
                <ul className="mt-3 grid grid-cols-2 gap-2">
                  {recoveryCodes.map((recoveryCode) => (
                    <li key={recoveryCode} className="rounded-[4px] bg-[#F5F5F6] px-3 py-2 text-center font-mono text-[13px] font-bold tracking-[.14em] text-[#282C3F]">
                      {recoveryCode}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2 text-[12px] leading-5 text-[#535766]">
                Recovery codes appear here once, right after you turn two-step sign-in on or issue a new set. If you
                lose your phone, sign in with a recovery code instead of the app code.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
