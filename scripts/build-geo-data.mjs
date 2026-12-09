/**
 * Build the web app's Bangladesh location data from the one CSV dataset.
 *
 * Source of truth: data/geo/*.csv (github.com/nuhil/bangladesh-geocode).
 * Output: apps/web/public/geo/*.json, fetched by the address picker.
 *
 * Run after changing the dataset:
 *   node scripts/build-geo-data.mjs
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "data", "geo");
const output = join(here, "..", "apps", "web", "public", "geo");

/** Minimal RFC-4180 CSV parser: quoted fields, escaped quotes, commas. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

const read = (name) => parseCsv(readFileSync(join(source, name), "utf8"));
const num = (value) => (value === undefined || value.trim() === "" ? null : Number(value));
const int = (value) => Number.parseInt(value, 10);
const text = (value) => (value === undefined || value.trim() === "" ? null : value.trim());

const files = {
  divisions: read("divisions.csv").map((c) => ({ id: int(c[0]), name: c[1], bnName: text(c[2]), lat: num(c[5]), lon: num(c[6]) })),
  districts: read("districts.csv").map((c) => ({ id: int(c[0]), divisionId: int(c[1]), name: c[2], bnName: text(c[3]) })),
  upazilas: read("upazilas.csv").map((c) => ({ id: int(c[0]), districtId: int(c[1]), name: c[2], bnName: text(c[3]), lat: num(c[6]), lon: num(c[7]) })),
  unions: read("unions.csv").map((c) => ({ id: int(c[0]), upazillaId: int(c[1]), name: c[2], bnName: text(c[3]) })),
  "city-corporations": read("city_corporations.csv").map((c) => ({ id: int(c[0]), divisionId: int(c[1]), districtId: int(c[2]), name: c[3], bnName: text(c[4]), lat: num(c[7]), lon: num(c[8]) })),
  postcodes: read("postcodes.csv").map((c) => ({
    id: int(c[0]), districtId: int(c[2]), upazilaId: int(c[3]), cityCorporationId: int(c[4]),
    thana: text(c[5]), postOffice: c[6], postcode: c[7], lat: num(c[8]), lon: num(c[9]),
  })),
};

mkdirSync(output, { recursive: true });
for (const [name, rows] of Object.entries(files)) {
  if (rows.some((row) => Number.isNaN(row.id))) throw new Error(`${name}.csv has a row without a numeric id`);
  writeFileSync(join(output, `${name}.json`), JSON.stringify(rows));
  console.log(`${name}: ${rows.length} rows`);
}
console.log(`Wrote geo JSON to ${output}`);
