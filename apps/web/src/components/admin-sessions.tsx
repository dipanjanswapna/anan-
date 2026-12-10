"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, LogOut, MonitorSmartphone, RefreshCw } from "lucide-react";
import { confirmAction } from "@/components/confirm-dialog";

type Session = {
  id: string;
  user: { id: string; name: string | null; email: string | null; phone: string | null; role: string };
  device: string | null;
  firstIp: string | null;
  lastIp: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

const pretty = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const when = (value: string) => new Date(value).toLocaleString("en-BD", { dateStyle: "medium", timeStyle: "short" });

/** Short, readable device label. The raw user agent stays in the tooltip. */
function deviceLabel(agent: string | null): string {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const os = /Android/.test(agent) ? "Android" : /iPhone|iPad|iPod/.test(agent) ? "iOS" : /Windows/.test(agent) ? "Windows" : /Mac OS X/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "Unknown OS";
  return `${browser} on ${os}`;
}

export function AdminSessions() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/sessions", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to load sessions.");
      setSessions(payload.sessions ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load sessions.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function revoke(session: Session) {
    const label = session.user.name || session.user.email || session.user.phone || "this account";
    if (!(await confirmAction({ title: `Sign ${label} out of this device?`, message: "They must sign in again.", confirmLabel: "Sign out device" }))) return;
    setBusy(session.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/sessions/${encodeURIComponent(session.id)}/revoke`, { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not sign out that session.");
      setNotice(`Signed out ${label}.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign out that session.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">ANAN Admin Console</p>
          <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Active sessions</h1>
          <p className="mt-1 text-sm text-[#535766]">Each signed-in device, its network and its last activity. Sign out a lost or shared device here.</p>
        </div>
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white"><RefreshCw size={14}/> Refresh</button>
      </header>

      {error && <p role="alert" className="mt-5 flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={16}/>{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-[4px] bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? <p className="py-20 text-center text-sm text-[#535766]">Loading sessions…</p> : !sessions.length ? (
        <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">No active sessions.</div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-[4px] border border-[#EAEAEC] bg-white">
          <table className="w-full min-w-[860px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAEAEC] text-[10px] font-bold uppercase tracking-[.08em] text-[#94969F]">
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">Network</th>
                <th className="px-4 py-3">Signed in</th>
                <th className="px-4 py-3">Last used</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id} className="border-b border-[#F0F0F1] align-top last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-bold text-[#282C3F]">{session.user.name || session.user.email || session.user.phone || "Unnamed account"}</p>
                    <p className="mt-0.5 text-[11px] text-[#535766]">{session.user.email || session.user.phone || "No contact"}</p>
                    <p className="mt-0.5 text-[10px] font-bold uppercase tracking-[.06em] text-[#94969F]">{pretty(session.user.role)}</p>
                  </td>
                  <td className="px-4 py-3" title={session.device ?? undefined}>
                    <p className="flex items-center gap-1.5 font-semibold text-[#282C3F]"><MonitorSmartphone size={13} className="text-[#94969F]"/>{deviceLabel(session.device)}</p>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-[#535766]">
                    <p>From {session.firstIp || "unknown"}</p>
                    <p className="text-[#94969F]">Last {session.lastIp || "unknown"}</p>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-[#535766]">{when(session.createdAt)}</td>
                  <td className="px-4 py-3 text-[11px] text-[#535766]">{when(session.lastUsedAt)}</td>
                  <td className="px-4 py-3 text-[11px] text-[#535766]">{when(session.expiresAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      disabled={busy === session.id}
                      onClick={() => void revoke(session)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-3 text-[10px] font-bold uppercase tracking-[.04em] text-[#535766] transition hover:border-[#282C3F] disabled:opacity-50"
                    >
                      <LogOut size={12}/> Sign out
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-5 text-[11px] text-[#94969F]">
        Device and network come from the request that opened the session. A session that appears on an unexpected network may be a shared or stolen token. Sign it out and ask the account holder to change their password.
      </p>
    </div>
  );
}
