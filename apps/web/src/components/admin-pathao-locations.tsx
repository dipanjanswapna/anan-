"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { toast } from "@/components/toast";

type Location = { id: string; kind: string; providerId: number; parentId: number | null; name: string };

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5";

export function AdminPathaoLocations() {
  const [accountId, setAccountId] = useState("");
  const [locations, setLocations] = useState<Location[]>([]);
  const [lastSync, setLastSync] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const accountsRes = await fetch("/api/admin/delivery/pathao/accounts", { cache: "no-store" });
      if (accountsRes.status === 401) { window.location.assign("/admin/login"); return; }
      const accountsPayload = await accountsRes.json().catch(() => null) as { accounts?: Array<{ id: string }> } | null;
      const id = accountId || accountsPayload?.accounts?.[0]?.id || "";
      if (!id) { setAccountId(""); setLocations([]); return; }
      setAccountId(id);
      const locationsRes = await fetch("/api/admin/delivery/pathao/locations", { cache: "no-store" });
      if (!locationsRes.ok) throw new Error("Pathao location cache could not load.");
      const payload = await locationsRes.json().catch(() => null) as { locations?: Location[] } | null;
      setLocations(Array.isArray(payload?.locations) ? payload.locations : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pathao location cache could not load.");
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  async function sync() {
    if (!accountId) return;
    setSyncing(true);
    try {
      const response = await fetch(`/api/admin/delivery/pathao/accounts/${encodeURIComponent(accountId)}/locations/sync`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const payload = await response.json().catch(() => null) as { message?: string; syncedAt?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? "Pathao location sync failed.");
      toast(payload?.message ?? "Pathao locations synced.");
      if (payload?.syncedAt) setLastSync(payload.syncedAt);
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Pathao location sync failed.", "error");
    } finally {
      setSyncing(false);
    }
  }

  const counts = locations.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.kind]: (acc[row.kind] ?? 0) + 1 }), {});

  return (
    <section className={card} aria-labelledby="admin-pathao-locations-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="admin-pathao-locations-title" className="text-[15px] font-extrabold text-[#282C3F]">Pathao location cache</h2>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[11.5px] font-bold text-[#5e526d] disabled:opacity-50">
            {loading ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Refresh
          </button>
          <button type="button" onClick={() => void sync()} disabled={!accountId || syncing} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">
            {syncing ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Sync locations
          </button>
        </div>
      </div>
      <p className="mt-1 text-[12px] text-[#535766]">Cities, zones and areas saved from the Pathao API. Sellers read this cache from their picker; an empty cache means no sync has run.</p>
      {error ? <p className="mt-2 rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
      <div className="mt-3 grid grid-cols-3 gap-3">
        {["CITY", "ZONE", "AREA"].map((kind) => (
          <div key={kind} className="rounded-[4px] border border-[#EAEAEC] px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5e526d]">{kind}</p>
            <p className="mt-0.5 text-[18px] font-extrabold text-[#282C3F]">{counts[kind] ?? 0}</p>
          </div>
        ))}
      </div>
      {lastSync ? <p className="mt-2 text-[11.5px] text-[#535766]">Last sync: {new Date(lastSync).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</p> : null}
      {!accountId && !loading ? (
        <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-5 text-center text-[12px] text-[#535766]">No central Pathao account yet. Add one above, then sync.</p>
      ) : null}
    </section>
  );
}
