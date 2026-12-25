"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "@/components/toast";

type Row = { providerId: number; parentId: number | null; name: string };

const field = "mt-1 h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";
const label = "block text-[10.5px] font-bold text-[#5e526d]";

export function SellerPathaoLocations() {
  const [cities, setCities] = useState<Row[]>([]);
  const [zones, setZones] = useState<Row[]>([]);
  const [areas, setAreas] = useState<Row[]>([]);
  const [cityId, setCityId] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [areaId, setAreaId] = useState("");
  const [storeId, setStoreId] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (kind: "CITY" | "ZONE" | "AREA", parentId?: number) => {
    setLoading(kind);
    setError("");
    try {
      const query = new URLSearchParams({ kind });
      if (parentId) query.set("parentId", String(parentId));
      const response = await fetch(`/api/seller/delivery/pathao-locations?${query}`, { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/seller/login"); return []; }
      const payload = await response.json().catch(() => null) as { locations?: Row[]; message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? "Pathao locations could not load.");
      return Array.isArray(payload?.locations) ? payload.locations : [];
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pathao locations could not load.");
      return [];
    } finally {
      setLoading("");
    }
  }, []);

  useEffect(() => {
    void load("CITY").then(setCities);
    // Saved identifiers fill the same form the picker writes to.
    void fetch("/api/seller/delivery/identifiers", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json().catch(() => null) as Promise<{ identifiers?: { pathaoStoreId?: string; pathaoCityId?: number; pathaoZoneId?: number; pathaoAreaId?: number } } | null>;
      })
      .then(async (payload) => {
        const saved = payload?.identifiers;
        if (!saved) return;
        setStoreId(saved.pathaoStoreId ?? "");
        if (saved.pathaoCityId) {
          setCityId(String(saved.pathaoCityId));
          const zoneRows = await load("ZONE", saved.pathaoCityId);
          setZones(zoneRows);
          if (saved.pathaoZoneId) {
            setZoneId(String(saved.pathaoZoneId));
            const areaRows = await load("AREA", saved.pathaoZoneId);
            setAreas(areaRows);
            if (saved.pathaoAreaId) setAreaId(String(saved.pathaoAreaId));
          }
        }
      })
      .catch(() => undefined);
  }, [load]);

  async function pickCity(value: string) {
    setCityId(value);
    setZoneId("");
    setAreaId("");
    setZones([]);
    setAreas([]);
    if (value) setZones(await load("ZONE", Number(value)));
  }

  async function pickZone(value: string) {
    setZoneId(value);
    setAreaId("");
    setAreas([]);
    if (value) setAreas(await load("AREA", Number(value)));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!cityId || !zoneId || !areaId) { toast("Choose a city, zone and area first.", "error"); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/seller/delivery/identifiers", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pathaoStoreId: storeId.trim() || undefined,
          pathaoCityId: Number(cityId),
          pathaoZoneId: Number(zoneId),
          pathaoAreaId: Number(areaId),
        }),
      });
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? "Pathao location could not be saved.");
      toast("Pathao store location saved.");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Pathao location could not be saved.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4" aria-labelledby="seller-pathao-title">
      <h3 id="seller-pathao-title" className="text-[14px] font-extrabold text-[#282C3F]">Pathao location picker</h3>
      <p className="mt-1 text-[12px] text-[#535766]">These rows come from the saved Pathao location cache. Ask Admin to run a location sync if the list is empty. Saving writes the Pathao store ID and city/zone/area IDs to your courier identifiers; it books nothing.</p>
      {error ? <p className="mt-2 rounded-[4px] bg-rose-50 px-3 py-2 text-[12px] text-rose-700" role="alert">{error}</p> : null}
      <form onSubmit={(event) => void save(event)} className="mt-3 space-y-3">
      <label className={label}>
        Pathao store ID
        <input className={field} value={storeId} onChange={(e) => setStoreId(e.target.value)} placeholder="From your Pathao merchant panel" maxLength={40} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          City
          <select className={field} value={cityId} onChange={(e) => void pickCity(e.target.value)} disabled={Boolean(loading)}>
            <option value="">{loading === "CITY" ? "Loading..." : "Choose a city"}</option>
            {cities.map((row) => <option key={row.providerId} value={row.providerId}>{row.name} ({row.providerId})</option>)}
          </select>
        </label>
        <label className={label}>
          Zone
          <select className={field} value={zoneId} onChange={(e) => void pickZone(e.target.value)} disabled={!cityId || Boolean(loading)}>
            <option value="">{loading === "ZONE" ? "Loading..." : cityId ? "Choose a zone" : "Pick a city first"}</option>
            {zones.map((row) => <option key={row.providerId} value={row.providerId}>{row.name} ({row.providerId})</option>)}
          </select>
        </label>
        <label className={label}>
          Area
          <select className={field} value={areaId} onChange={(e) => setAreaId(e.target.value)} disabled={!zoneId || Boolean(loading)}>
            <option value="">{loading === "AREA" ? "Loading..." : zoneId ? "Choose an area" : "Pick a zone first"}</option>
            {areas.map((row) => <option key={row.providerId} value={row.providerId}>{row.name} ({row.providerId})</option>)}
          </select>
        </label>
      </div>
      {!cities.length && loading !== "CITY" ? (
        <p className="mt-3 rounded-[4px] border border-dashed border-[#EAEAEC] px-4 py-4 text-center text-[12px] text-[#535766]">
          No cached Pathao city yet. Admin must sync the Pathao location cache first.
        </p>
      ) : null}
      {loading ? (
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-[#535766]"><LoaderCircle size={12} className="animate-spin" aria-hidden /> Loading {loading.toLowerCase()} rows...</p>
      ) : null}
      {cityId && zoneId && areaId ? (
        <p className="mt-1 text-[11.5px] text-[#535766]">Selected Pathao IDs: city {cityId}, zone {zoneId}, area {areaId}.</p>
      ) : null}
      <button type="submit" disabled={saving || !cityId || !zoneId || !areaId} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 text-[11.5px] font-bold text-white disabled:opacity-50">
        {saving ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Save Pathao store location
      </button>
      </form>
    </section>
  );
}
