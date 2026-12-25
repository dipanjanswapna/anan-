import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Server-side reader for the single Bangladesh geo dataset in
 * `apps/web/public/geo` (the same files the web picker uses). No second copy
 * is shipped with the API.
 *
 * The dataset is small and read-only, so each file is cached in memory after
 * the first read. A missing dataset makes validation fail closed with a clear
 * message instead of accepting unverified IDs.
 */

type DivisionRow = { id: number; name: string };
type DistrictRow = { id: number; divisionId: number; name: string };
type UpazilaRow = { id: number; districtId: number; name: string };
type PostcodeRow = { id: number; districtId: number; upazilaId: number | null; postOffice: string; postcode: string };

type GeoData = {
  divisions: Map<number, DivisionRow>;
  districts: Map<number, DistrictRow>;
  upazilas: Map<number, UpazilaRow>;
  postcodes: Map<number, PostcodeRow>;
};

let cached: GeoData | null | undefined;

function geoDir(): string | null {
  const candidates = [
    join(process.cwd(), "../web/public/geo"),
    join(process.cwd(), "apps/web/public/geo"),
    join(process.cwd(), "../../apps/web/public/geo"),
    join(__dirname, "../../../web/public/geo"),
    join(__dirname, "../../../../web/public/geo"),
  ];
  return candidates.find((dir) => existsSync(join(dir, "districts.json"))) ?? null;
}

export function loadGeo(): GeoData | null {
  if (cached !== undefined) return cached;
  const dir = geoDir();
  if (!dir) {
    cached = null;
    return null;
  }
  try {
    const read = <T>(name: string): T[] => JSON.parse(readFileSync(join(dir, name), "utf8")) as T[];
    cached = {
      divisions: new Map(read<DivisionRow>("divisions.json").map((row) => [row.id, row])),
      districts: new Map(read<DistrictRow>("districts.json").map((row) => [row.id, row])),
      upazilas: new Map(read<UpazilaRow>("upazilas.json").map((row) => [row.id, row])),
      postcodes: new Map(read<PostcodeRow>("postcodes.json").map((row) => [row.id, row])),
    };
  } catch {
    cached = null;
  }
  return cached;
}

export type GeoIds = {
  divisionId?: number | null;
  districtId?: number | null;
  upazilaId?: number | null;
  postcodeId?: number | null;
};

export type GeoCheck = { ok: true; names: { division?: string; district?: string; upazila?: string; postcode?: string } } | { ok: false; errors: string[] };

/**
 * Validate whichever geo IDs are present: each must exist and belong to its
 * parent (division -> district -> upazila; postcode -> district/upazila when
 * the postcode row names one). Empty input is valid here; callers decide
 * whether IDs are required.
 */
export function validateGeoIds(input: GeoIds): GeoCheck {
  const data = loadGeo();
  if (!data) return { ok: false, errors: ["The Bangladesh geo dataset is not available on the server, so geo IDs cannot be verified."] };
  const errors: string[] = [];
  const names: { division?: string; district?: string; upazila?: string; postcode?: string } = {};
  const division = input.divisionId != null ? data.divisions.get(input.divisionId) : undefined;
  const district = input.districtId != null ? data.districts.get(input.districtId) : undefined;
  const upazila = input.upazilaId != null ? data.upazilas.get(input.upazilaId) : undefined;
  const postcode = input.postcodeId != null ? data.postcodes.get(input.postcodeId) : undefined;
  if (input.divisionId != null && !division) errors.push("The division ID is not in the Bangladesh geo dataset.");
  if (input.districtId != null && !district) errors.push("The district ID is not in the Bangladesh geo dataset.");
  if (input.upazilaId != null && !upazila) errors.push("The upazila ID is not in the Bangladesh geo dataset.");
  if (input.postcodeId != null && !postcode) errors.push("The postcode ID is not in the Bangladesh geo dataset.");
  if (division && district && district.divisionId !== division.id) errors.push("The district does not belong to the chosen division.");
  if (district && upazila && upazila.districtId !== district.id) errors.push("The upazila does not belong to the chosen district.");
  if (postcode && district && postcode.districtId !== district.id) errors.push("The postcode does not belong to the chosen district.");
  if (postcode && upazila && postcode.upazilaId != null && postcode.upazilaId !== upazila.id) errors.push("The postcode does not belong to the chosen upazila.");
  if (errors.length) return { ok: false, errors };
  if (division) names.division = division.name;
  if (district) names.district = district.name;
  if (upazila) names.upazila = upazila.name;
  if (postcode) names.postcode = postcode.postcode;
  return { ok: true, names };
}

/** Test hook: drop the cached dataset. */
export function resetGeoCache() {
  cached = undefined;
}

/** Look up one geo unit name by level (DISTRICT/THANA/POSTCODE). */
export function geoUnitName(level: string, id: number): { ok: true; name: string } | { ok: false } {
  const data = loadGeo();
  if (!data) return { ok: false };
  if (level === "DISTRICT") {
    const row = data.districts.get(id);
    return row ? { ok: true, name: row.name } : { ok: false };
  }
  if (level === "THANA") {
    const row = data.upazilas.get(id);
    return row ? { ok: true, name: row.name } : { ok: false };
  }
  if (level === "POSTCODE") {
    const row = data.postcodes.get(id);
    return row ? { ok: true, name: `${row.postOffice} (${row.postcode})` } : { ok: false };
  }
  return { ok: false };
}
