"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, LoaderCircle, ShieldCheck } from "lucide-react";
import { TotpSetupDetails } from "@/components/totp-setup-details";

const field =
  "h-10 w-full rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-[#FF3F6C]";
const label = "mb-1 block text-[10px] font-bold uppercase tracking-[.07em] text-[#535766]";
const primary =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-[4px] bg-[#D61C4E] px-3.5 text-[11px] font-bold uppercase tracking-[.05em] text-white transition hover:bg-[#C21847] disabled:opacity-60";
const quiet =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-3.5 text-[11px] font-bold uppercase tracking-[.05em] text-[#282C3F] transition hover:border-[#282C3F] disabled:opacity-60";
const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";

async function readJson(response: Response) {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(data.message ?? "Request failed. Try again."));
  return data;
}

function PasswordChangeSection() {
  const [hasPassword, setHasPassword] = useState(true);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/account/me", { cache: "no-store" })
      .then((response) => response.json().catch(() => ({})))
      .then((data) => setHasPassword((data as { user?: { hasPassword?: boolean } }).user?.hasPassword !== false))
      .catch(() => setHasPassword(true));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setError("");
    if (newPassword !== confirmPassword) {
      setError("Both new passwords must match.");
      return;
    }
    setBusy(true);
    try {
      const path = hasPassword ? "/api/auth/password/password/change" : "/api/auth/password/password/set";
      const body = hasPassword
        ? JSON.stringify({ currentPassword, newPassword })
        : JSON.stringify({ newPassword, confirmPassword });
      const data = await readJson(
        await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        }),
      );
      setMessage(String(data.message ?? (hasPassword ? "Your password is updated." : "Your ANAN password is set.")));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (!hasPassword) setHasPassword(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (hasPassword ? "Your password could not be changed." : "Your password could not be set."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <h2 className="text-[14px] font-extrabold text-[#282C3F]">{hasPassword ? "Change password" : "Set ANAN password"}</h2>
      <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">{hasPassword ? "Enter your current password and choose a new strong password. Other devices will be signed out." : "Create a password so you can also sign in with your email address and password, not only Google."}</p>
      <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-3" noValidate>
        {hasPassword ? (
          <div>
            <label className={label} htmlFor="current-password">Current password</label>
            <input id="current-password" type="password" autoComplete="current-password" className={field} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </div>
        ) : null}
        <div>
          <label className={label} htmlFor="account-new-password">{hasPassword ? "New password" : "Password"}</label>
          <input id="account-new-password" type="password" autoComplete="new-password" className={field} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
        </div>
        <div>
          <label className={label} htmlFor="account-confirm-password">Confirm password</label>
          <input id="account-confirm-password" type="password" autoComplete="new-password" className={field} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        </div>
        {error ? <p role="alert" className="text-[11.5px] font-semibold text-[#FF5722] sm:col-span-3">{error}</p> : null}
        {message ? <p role="status" className="text-[11.5px] font-semibold text-[#037A61] sm:col-span-3">{message}</p> : null}
        <div className="sm:col-span-3">
          <button type="submit" disabled={busy || (hasPassword && !currentPassword) || !newPassword || !confirmPassword} className={primary}>{busy ? "Updating…" : hasPassword ? "Update password" : "Set password"}</button>
        </div>
      </form>
    </section>
  );
}

type TotpStatus = {
  available: boolean;
  enabled: boolean;
  enrolledAt: string | null;
  recoveryCodesRemaining: number;
  hasPassword: boolean;
  emailVerified: boolean;
};

function TwoFactorSection() {
  const [status, setStatus] = useState<TotpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [mode, setMode] = useState<"none" | "disable" | "regenerate">("none");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await readJson(await fetch("/api/auth/password/customer/totp/status", { cache: "no-store" }));
      setStatus(data as unknown as TotpStatus);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load two-factor status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function beginSetup() {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const data = await readJson(
        await fetch("/api/auth/password/customer/totp/begin", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password }),
        }),
      );
      setSetup({ secret: String(data.secret ?? ""), uri: String(data.otpauthUri ?? "") });
      setMessage(String(data.message ?? "Scan the QR code and confirm with a code."));
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Two-factor setup could not start.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const data = await readJson(
        await fetch("/api/auth/password/customer/totp/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password, code: code.trim() }),
        }),
      );
      setRecoveryCodes(Array.isArray(data.recoveryCodes) ? data.recoveryCodes.map(String) : []);
      setMessage(String(data.message ?? "Two-factor authentication is on."));
      setSetup(null);
      setCode("");
      setPassword("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  async function disableOrRegenerate(event: FormEvent) {
    event.preventDefault();
    if (mode === "none") return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const path = mode === "disable" ? "disable" : "recovery-codes/regenerate";
      const data = await readJson(
        await fetch(`/api/auth/password/customer/totp/${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password, code: code.trim() }),
        }),
      );
      setMessage(String(data.message ?? "Done."));
      if (Array.isArray(data.recoveryCodes)) setRecoveryCodes(data.recoveryCodes.map(String));
      setPassword("");
      setCode("");
      setMode("none");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function copyRecovery() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-[#282C3F]"><ShieldCheck size={15} aria-hidden /> Two-factor authentication</h2>
          <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">Add another layer of protection with Google Authenticator or another TOTP app.</p>
        </div>
        {status ? (
          <span className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold ${status.enabled ? "bg-emerald-50 text-emerald-700" : "bg-[#F5F5F6] text-[#535766]"}`}>
            {status.enabled ? "ENABLED" : "OFF"}
          </span>
        ) : null}
      </div>

      {loading ? (
        <p className="mt-3 flex items-center gap-2 text-[12px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" aria-hidden /> Loading two-factor status…</p>
      ) : !status ? null : !status.available ? (
        <p className="mt-3 text-[12px] text-[#B33E00]">Two-factor authentication is not configured on this server yet.</p>
      ) : recoveryCodes.length ? (
        <div className="mt-4">
          <p className="text-[11px] font-bold uppercase tracking-[.06em] text-[#037A61]">Save your recovery codes</p>
          <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">These codes are shown once. Each code works once if you lose your authenticator.</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-[4px] bg-[#F5F5F6] p-3 font-mono text-[12px] font-bold sm:grid-cols-5">
            {recoveryCodes.map((recovery) => <span key={recovery}>{recovery}</span>)}
          </div>
          <button type="button" onClick={() => void copyRecovery()} className={`${quiet} mt-2`}><Copy size={13} aria-hidden /> {copied ? "Copied" : "Copy codes"}</button>
          <button type="button" onClick={() => setRecoveryCodes([])} className={`${primary} ml-2 mt-2`}>I saved them</button>
        </div>
      ) : !status.enabled ? (
        setup ? (
          <form onSubmit={confirmSetup} className="mt-4 space-y-3">
            <TotpSetupDetails secret={setup.secret} uri={setup.uri} />
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className={label} htmlFor="totp-setup-password">Account password {status.hasPassword ? "" : "(not set)"}</label>
                <input id="totp-setup-password" type="password" autoComplete="current-password" className={field} value={password} onChange={(event) => setPassword(event.target.value)} disabled={!status.hasPassword} />
              </div>
              <div>
                <label className={label} htmlFor="totp-setup-code">6-digit code from the app</label>
                <input id="totp-setup-code" inputMode="numeric" maxLength={6} className={field} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" />
              </div>
            </div>
            <button type="submit" disabled={busy || code.length !== 6} className={primary}>{busy ? "Verifying…" : "Turn on two-factor authentication"}</button>
          </form>
        ) : (
          <div className="mt-4 space-y-2">
            {!status.emailVerified ? (
              <p className="rounded-[4px] border border-[#FFE2B8] bg-[#FFFBF2] px-3 py-2 text-[11.5px] leading-5 text-[#8A5A00]">
                Verify your email address above before turning on two-factor authentication.
              </p>
            ) : null}
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <label className={label} htmlFor="totp-begin-password">Account password {status.hasPassword ? "" : "(not set)"}</label>
                <input id="totp-begin-password" type="password" autoComplete="current-password" className={field} value={password} onChange={(event) => setPassword(event.target.value)} disabled={!status.hasPassword} />
              </div>
              <button type="button" disabled={busy || !status.emailVerified} onClick={() => void beginSetup()} className={primary}>{busy ? "Starting…" : "Enable 2FA"}</button>
            </div>
          </div>
        )
      ) : (
        <div className="mt-4">
          <p className="text-[11.5px] leading-5 text-[#535766]">
            Authenticator app is active{status.enrolledAt ? ` since ${new Date(status.enrolledAt).toLocaleDateString()}` : ""}. Recovery codes left: {status.recoveryCodesRemaining}.
          </p>
          {mode === "none" ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setMode("regenerate")} className={quiet}>Regenerate recovery codes</button>
              <button type="button" onClick={() => setMode("disable")} className={quiet}>Disable 2FA</button>
            </div>
          ) : (
            <form onSubmit={disableOrRegenerate} className="mt-3 space-y-2 rounded-[4px] border border-[#EAEAEC] p-3">
              <p className="text-[11.5px] font-bold text-[#282C3F]">{mode === "disable" ? "Turn off two-factor authentication" : "Regenerate recovery codes"}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className={label} htmlFor="totp-manage-password">Account password {status.hasPassword ? "" : "(not set)"}</label>
                  <input id="totp-manage-password" type="password" autoComplete="current-password" className={field} value={password} onChange={(event) => setPassword(event.target.value)} disabled={!status.hasPassword} />
                </div>
                <div>
                  <label className={label} htmlFor="totp-manage-code">{mode === "disable" ? "Authenticator or recovery code" : "Authenticator code"}</label>
                  <input id="totp-manage-code" inputMode="text" maxLength={9} className={field} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder={mode === "disable" ? "000000 or XXXX-XXXX" : "000000"} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy || !code.trim()} className={primary}>{busy ? "Saving…" : mode === "disable" ? "Confirm disable" : "Regenerate codes"}</button>
                <button type="button" onClick={() => { setMode("none"); setPassword(""); setCode(""); }} className={quiet}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
      {error ? <p role="alert" className="mt-3 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
      {message ? <p role="status" className="mt-3 text-[11.5px] font-semibold text-[#037A61]">{message}</p> : null}
    </section>
  );
}

type SessionRow = {
  id: string;
  current: boolean;
  device: string | null;
  firstIp: string | null;
  lastIp: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

function DevicesSection() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await readJson(await fetch("/api/auth/password/sessions", { cache: "no-store" }));
      const rows = Array.isArray(data.sessions) ? (data.sessions as SessionRow[]) : [];
      setSessions(rows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load devices.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(id: string) {
    setBusy(id);
    setError("");
    setMessage("");
    try {
      const data = await readJson(await fetch(`/api/auth/sessions/${id}/revoke`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
      setMessage(String(data.message ?? "Device signed out."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign out that device.");
    } finally {
      setBusy("");
    }
  }

  async function revokeOthers() {
    setBusy("others");
    setError("");
    setMessage("");
    try {
      const data = await readJson(await fetch("/api/auth/sessions/revoke-others", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
      setMessage(String(data.message ?? "Other devices signed out."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign out other devices.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-extrabold text-[#282C3F]">Active devices</h2>
          <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">Maximum 2 active devices. A new sign-in signs out the oldest device.</p>
        </div>
        <button type="button" disabled={busy !== "" || sessions.length <= 1} onClick={() => void revokeOthers()} className={quiet}>{busy === "others" ? "Signing out…" : "Sign out other devices"}</button>
      </div>
      {loading ? (
        <p className="mt-3 text-[12px] text-[#535766]">Loading devices…</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#EAEAEC] px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[12px] font-bold text-[#282C3F]">{session.device || "Unknown device"} {session.current ? <span className="ml-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] text-emerald-700">THIS DEVICE</span> : null}</p>
                <p className="mt-0.5 text-[10.5px] text-[#5F636E]">Last active {new Date(session.lastUsedAt).toLocaleString()}{session.lastIp ? ` · IP ${session.lastIp}` : ""}</p>
              </div>
              {!session.current ? (
                <button type="button" disabled={busy !== ""} onClick={() => void revoke(session.id)} className={quiet}>{busy === session.id ? "Signing out…" : "Sign out"}</button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error ? <p role="alert" className="mt-3 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
      {message ? <p role="status" className="mt-3 text-[11.5px] font-semibold text-[#037A61]">{message}</p> : null}
    </section>
  );
}

type HistoryRow = { id: string; action: string; outcome: string; ipAddress: string | null; detail: string | null; createdAt: string };

const actionLabel: Record<string, string> = {
  SIGNUP: "Account created",
  PASSWORD_LOGIN: "Password sign-in",
  GOOGLE_ONE_TAP: "Google sign-in",
  LOGIN_LOCKED: "Sign-in locked",
  MFA_VERIFIED: "2FA verified",
  MFA_RECOVERY_USED: "Recovery code used",
  PASSWORD_RESET: "Password reset",
  PASSWORD_CHANGED: "Password changed",
};

function LoginHistorySection() {
  const [events, setEvents] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth/password/login-history", { cache: "no-store" })
      .then((response) => readJson(response))
      .then((data) => setEvents(Array.isArray(data.events) ? (data.events as HistoryRow[]) : []))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load login history."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <section className={card}>
      <h2 className="text-[14px] font-extrabold text-[#282C3F]">Login activity</h2>
      <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">Recent sign-ins, 2FA checks and password changes on your account.</p>
      {loading ? (
        <p className="mt-3 text-[12px] text-[#535766]">Loading activity…</p>
      ) : events.length === 0 ? (
        <p className="mt-3 text-[12px] text-[#535766]">No sign-in activity recorded yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#F2F2F4] rounded-[4px] border border-[#EAEAEC]">
          {events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-[#282C3F]">{actionLabel[event.action] ?? event.action}</p>
                <p className="text-[10.5px] text-[#5F636E]">{new Date(event.createdAt).toLocaleString()}{event.ipAddress ? ` · IP ${event.ipAddress}` : ""}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold ${event.outcome === "success" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{event.outcome.toUpperCase()}</span>
            </li>
          ))}
        </ul>
      )}
      {error ? <p role="alert" className="mt-3 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
    </section>
  );
}

type IdentityRow = { provider: string; identifier: string | null; verified: boolean; canUnlink: boolean };

function LinkedIdentitiesSection() {
  const [identities, setIdentities] = useState<IdentityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await readJson(await fetch("/api/auth/password/identities", { cache: "no-store" }));
      setIdentities(Array.isArray(data.identities) ? (data.identities as IdentityRow[]) : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load linked identities.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function unlinkGoogle() {
    const password = window.prompt("Enter your account password to confirm removing Google sign-in.");
    if (!password) return;
    setBusy("google");
    setError("");
    setMessage("");
    try {
      const data = await readJson(await fetch("/api/auth/password/identities/google/unlink", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }));
      setMessage(String(data.message ?? "Google sign-in removed."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to unlink Google.");
    } finally {
      setBusy("");
    }
  }

  const providerLabel: Record<string, string> = { email: "Email", password: "Password", google: "Google", mobile: "Mobile number" };

  return (
    <section className={card}>
      <h2 className="text-[14px] font-extrabold text-[#282C3F]">Linked sign-in methods</h2>
      <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">How you can sign in to this account. Google can be removed only when a password is set.</p>
      {loading ? (
        <p className="mt-3 text-[12px] text-[#535766]">Loading…</p>
      ) : identities.length === 0 ? (
        <p className="mt-3 text-[12px] text-[#535766]">No sign-in methods found.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {identities.map((identity, index) => (
            <li key={`${identity.provider}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#EAEAEC] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-[#282C3F]">{providerLabel[identity.provider] ?? identity.provider}</p>
                <p className="mt-0.5 text-[10.5px] text-[#5F636E]">{identity.identifier ?? "—"} · {identity.verified ? "verified" : "unverified"}</p>
              </div>
              {identity.provider === "google" && identity.canUnlink ? (
                <button type="button" disabled={busy !== ""} onClick={() => void unlinkGoogle()} className={quiet}>{busy === "google" ? "Removing…" : "Remove"}</button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error ? <p role="alert" className="mt-3 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
      {message ? <p role="status" className="mt-3 text-[11.5px] font-semibold text-[#037A61]">{message}</p> : null}
    </section>
  );
}

export function CustomerSecurityCenter() {
  return (
    <div className="space-y-4">
      <LinkedIdentitiesSection />
      <PasswordChangeSection />
      <TwoFactorSection />
      <DevicesSection />
      <LoginHistorySection />
    </div>
  );
}
