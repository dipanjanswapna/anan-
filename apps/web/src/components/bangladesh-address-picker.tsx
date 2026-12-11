"use client";

import { useEffect, useMemo, useState } from "react";
import { LoaderCircle, MapPin, Navigation } from "lucide-react";

export type GeoPatch = {
  division?: string;
  district?: string;
  upazila?: string;
  area?: string;
  postalCode?: string;
  divisionId?: number;
  districtId?: number;
  upazilaId?: number;
  unionId?: number;
  cityCorporationId?: number;
  postcodeId?: number;
  latitude?: number;
  longitude?: number;
};

type Division = { id: number; name: string; bnName: string | null };
type District = { id: number; divisionId: number; name: string };
type Upazila = { id: number; districtId: number; name: string; lat: number | null; lon: number | null };
type Union = { id: number; upazillaId: number; name: string };
type CityCorporation = { id: number; districtId: number; name: string; lat: number | null; lon: number | null };
type Postcode = {
  id: number;
  districtId: number | null;
  upazilaId: number | null;
  cityCorporationId: number | null;
  thana: string | null;
  postOffice: string;
  postcode: string;
  lat: number | null;
  lon: number | null;
};

type GeoData = {
  divisions: Division[];
  districts: District[];
  upazilas: Upazila[];
  unions: Union[];
  cities: CityCorporation[];
  postcodes: Postcode[];
};

const field = "mt-1 h-11 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[13px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100 disabled:bg-[#f7f4fb] disabled:text-[#94969F]";
const label = "block text-[11px] font-bold text-[#5e526d]";

const EMPTY: GeoData = { divisions: [], districts: [], upazilas: [], unions: [], cities: [], postcodes: [] };

/**
 * The full BBS / Post Office geocode set is published as static JSON in
 * `public/geo`, generated from the `bangladesh-geocode` dataset. The picker
 * reads those files instead of round-tripping to the API for every dropdown,
 * so a slow or restarting API can no longer leave the selects empty.
 */
let geoCache: GeoData | null = null;

async function loadJson<T>(name: string): Promise<T[]> {
  const response = await fetch(`/geo/${name}.json`, { cache: "force-cache" });
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
  const payload = await response.json();
  return Array.isArray(payload) ? (payload as T[]) : [];
}

async function loadGeo(): Promise<GeoData> {
  if (geoCache) return geoCache;
  const [divisions, districts, upazilas, unions, cities, postcodes] = await Promise.all([
    loadJson<Division>("divisions"),
    loadJson<District>("districts"),
    loadJson<Upazila>("upazilas"),
    loadJson<Union>("unions"),
    loadJson<CityCorporation>("city-corporations"),
    loadJson<Postcode>("postcodes"),
  ]);
  geoCache = { divisions, districts, upazilas, unions, cities, postcodes };
  return geoCache;
}

function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * Cascading Bangladesh location picker backed by the imported BBS / Post
 * Office geocode tables, plus an OpenStreetMap view of the chosen point.
 */
export function BangladeshAddressPicker({
  value,
  onChange,
}: {
  value: GeoPatch;
  onChange: (patch: GeoPatch) => void;
}) {
  const [geo, setGeo] = useState<GeoData>(geoCache ?? EMPTY);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(geoCache ? "ready" : "loading");
  const [note, setNote] = useState("");
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadGeo()
      .then((data) => {
        if (cancelled) return;
        setGeo(data);
        setStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const districts = useMemo(
    () => (value.divisionId ? geo.districts.filter((item) => item.divisionId === value.divisionId).sort(byName) : []),
    [geo.districts, value.divisionId],
  );
  const upazilas = useMemo(
    () => (value.districtId ? geo.upazilas.filter((item) => item.districtId === value.districtId).sort(byName) : []),
    [geo.upazilas, value.districtId],
  );
  const cities = useMemo(
    () => (value.districtId ? geo.cities.filter((item) => item.districtId === value.districtId) : []),
    [geo.cities, value.districtId],
  );
  const unions = useMemo(
    () => (value.upazilaId ? geo.unions.filter((item) => item.upazillaId === value.upazilaId).sort(byName) : []),
    [geo.unions, value.upazilaId],
  );
  const postcodes = useMemo(() => {
    if (value.upazilaId) return geo.postcodes.filter((item) => item.upazilaId === value.upazilaId);
    if (value.cityCorporationId) return geo.postcodes.filter((item) => item.cityCorporationId === value.cityCorporationId);
    return [];
  }, [geo.postcodes, value.cityCorporationId, value.upazilaId]);

  const lat = value.latitude;
  const lon = value.longitude;
  const mapSrc = useMemo(() => {
    const latitude = lat ?? 23.8103;
    const longitude = lon ?? 90.4125;
    const delta = 0.05;
    const bbox = [longitude - delta, latitude - delta, longitude + delta, latitude + delta].join(",");
    return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${latitude},${longitude}`;
  }, [lat, lon]);

  function resetBelow(patch: GeoPatch): GeoPatch {
    return {
      districtId: undefined, district: "", upazilaId: undefined, upazila: "",
      cityCorporationId: undefined, unionId: undefined, postcodeId: undefined, postalCode: "",
      ...patch,
    };
  }

  function chooseDivision(id: number) {
    const division = geo.divisions.find((item) => item.id === id);
    onChange({ ...resetBelow({}), divisionId: id, division: division?.name ?? "" });
  }
  function chooseDistrict(id: number) {
    const district = geo.districts.find((item) => item.id === id);
    onChange({
      ...resetBelow({}), divisionId: value.divisionId, districtId: id, district: district?.name ?? "",
    });
  }
  function chooseUpazila(id: number) {
    const upazila = geo.upazilas.find((item) => item.id === id);
    onChange({
      ...resetBelow({}),
      division: value.division, divisionId: value.divisionId,
      district: value.district, districtId: value.districtId,
      upazilaId: id, upazila: upazila?.name ?? "",
      ...(upazila?.lat != null ? { latitude: upazila.lat } : {}),
      ...(upazila?.lon != null ? { longitude: upazila.lon } : {}),
    });
  }
  function chooseCity(id: number) {
    const city = geo.cities.find((item) => item.id === id);
    onChange({
      ...resetBelow({}),
      division: value.division, divisionId: value.divisionId,
      district: value.district, districtId: value.districtId,
      upazila: value.upazila || city?.name || "",
      cityCorporationId: id, area: value.area || city?.name || "",
      ...(city?.lat != null ? { latitude: city.lat } : {}),
      ...(city?.lon != null ? { longitude: city.lon } : {}),
    });
  }
  function chooseUnion(id: number) {
    const union = geo.unions.find((item) => item.id === id);
    onChange({ unionId: id, area: union?.name ?? "" });
  }
  function choosePostcode(id: number) {
    const postcode = geo.postcodes.find((item) => item.id === id);
    if (!postcode) return;
    onChange({
      postcodeId: postcode.id,
      postalCode: postcode.postcode,
      // Never replace a locality the buyer already wrote.
      ...(value.area ? {} : { area: postcode.thana ?? postcode.postOffice }),
      ...(postcode.lat != null ? { latitude: postcode.lat } : {}),
      ...(postcode.lon != null ? { longitude: postcode.lon } : {}),
    });
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setNote("This browser cannot read your location.");
      return;
    }
    setLocating(true);
    setNote("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const candidates = [
          ...geo.upazilas.map((row) => ({ kind: "upazila" as const, row })),
          ...geo.cities.map((row) => ({ kind: "city" as const, row })),
        ].filter((entry) => entry.row.lat != null && entry.row.lon != null);
        let best: (typeof candidates)[number] | null = null;
        let bestKm = Number.POSITIVE_INFINITY;
        for (const entry of candidates) {
          const km = haversineKm(latitude, longitude, entry.row.lat as number, entry.row.lon as number);
          if (km < bestKm) {
            best = entry;
            bestKm = km;
          }
        }
        if (!best) {
          onChange({ latitude, longitude });
          setNote("We saved the map pin. Choose your division and district above.");
          setLocating(false);
          return;
        }
        const upazilaRow = best.kind === "upazila" ? best.row : null;
        const cityRow = best.kind === "city" ? best.row : null;
        const districtId = upazilaRow?.districtId ?? cityRow?.districtId;
        const district = geo.districts.find((item) => item.id === districtId);
        onChange({
          divisionId: district?.divisionId,
          division: geo.divisions.find((item) => item.id === district?.divisionId)?.name ?? "",
          districtId,
          district: district?.name ?? "",
          upazilaId: upazilaRow?.id,
          upazila: upazilaRow?.name ?? cityRow?.name ?? "",
          cityCorporationId: cityRow?.id,
          area: cityRow?.name ?? "",
          latitude,
          longitude,
        });
        setNote(`Nearest area: ${best.row.name}, ${district?.name ?? ""}. Add your house address below.`);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setNote("Location permission was refused. Choose your area from the lists.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="col-span-2 space-y-2.5">
      {status === "loading" ? (
        <p className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#6f6380]">
          <LoaderCircle size={12} className="animate-spin" /> Loading divisions, districts and post offices…
        </p>
      ) : null}
      {status === "error" ? (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10.5px] font-semibold text-amber-800">
          The full location list could not load. Reload the page, or type your division, district and postcode below.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2.5">
        <label className={label}>
          Division
          <select className={field} required value={value.divisionId ?? ""} onChange={(event) => chooseDivision(Number(event.target.value))}>
            <option value="" disabled>Select division</option>
            {geo.divisions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>
          District
          <select className={field} required disabled={!value.divisionId} value={value.districtId ?? ""} onChange={(event) => chooseDistrict(Number(event.target.value))}>
            <option value="" disabled>{value.divisionId ? "Select district" : "Select division first"}</option>
            {districts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>
          Upazila
          <select className={field} disabled={!value.districtId} value={value.upazilaId ?? ""} onChange={(event) => chooseUpazila(Number(event.target.value))}>
            <option value="">{value.districtId ? "Select upazila" : "Select district first"}</option>
            {upazilas.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>
          City corporation
          <select className={field} disabled={!value.districtId || !cities.length} value={value.cityCorporationId ?? ""} onChange={(event) => chooseCity(Number(event.target.value))}>
            <option value="">{!value.districtId ? "Select district first" : cities.length ? "Select city corporation" : "Not in this district"}</option>
            {cities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>
          Union / area
          <select className={field} disabled={!value.upazilaId} value={value.unionId ?? ""} onChange={(event) => chooseUnion(Number(event.target.value))}>
            <option value="">{value.upazilaId ? "Select union (optional)" : "Select upazila first"}</option>
            {unions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={label}>
          Post office / postcode
          <select className={field} disabled={!postcodes.length} value={value.postcodeId ?? ""} onChange={(event) => choosePostcode(Number(event.target.value))}>
            <option value="">{postcodes.length ? "Select post office" : "Select upazila or city first"}</option>
            {postcodes.map((item) => <option key={item.id} value={item.id}>{item.postOffice} — {item.postcode}</option>)}
          </select>
        </label>
        <label className={label}>
          Post code
          <input
            className={field}
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            placeholder="e.g. 1212"
            value={value.postalCode ?? ""}
            onChange={(event) => onChange({ postalCode: event.target.value.replace(/[^0-9]/g, "").slice(0, 4) })}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={useMyLocation} disabled={locating || status !== "ready"} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 text-[11px] font-bold text-brand-700 disabled:opacity-60">
          {locating ? <LoaderCircle size={13} className="animate-spin" /> : <Navigation size={13} />}
          {locating ? "Finding your area…" : "Use my current location"}
        </button>
        <span className="inline-flex items-center gap-1 text-[10.5px] text-[#8b7f9b]"><MapPin size={12} />{lat != null && lon != null ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : "No map pin yet"}</span>
      </div>
      {note ? <p className="text-[10.5px] text-[#6f6380]">{note}</p> : null}
      <div className="overflow-hidden rounded-xl border border-[#EAEAEC]">
        <iframe title="Delivery location map" src={mapSrc} className="h-48 w-full" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
      </div>
      <p className="text-[10px] leading-4 text-[#94969F]">Map data © OpenStreetMap contributors. The pin shows the selected post office, upazila or your device location; write the exact house address below.</p>
    </div>
  );
}
