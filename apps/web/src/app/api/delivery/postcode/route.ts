import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

/**
 * Public postcode check for the product page.
 *
 * The place names (post office, thana, district, division, upazila) come
 * from the same static geo files the address picker uses, so the details
 * match the saved address exactly. The fee and the delivery days come from
 * the API, which reads the same DeliveryRate table and courier toggles the
 * checkout and the sellers use. No sign-in is needed: the caller only
 * learns the public price for a public destination it typed itself.
 */

export async function GET(request: NextRequest) {
  const postcode = (request.nextUrl.searchParams.get("postcode") ?? "").trim();
  const subtotalPaisa = (request.nextUrl.searchParams.get("subtotalPaisa") ?? "").trim();
  if (!/^\d{4}$/.test(postcode)) {
    return NextResponse.json({ message: "Enter a 4-digit Bangladeshi postcode." }, { status: 400 });
  }

  let place: {
    postOffice: string;
    thana: string | null;
    area: string | null;
    district: string | null;
    division: string | null;
    upazila: string | null;
    city: string | null;
  } | null = null;
  let divisionName: string | null = null;
  try {
    // Read the geo files from disk, not by fetching our own public URL:
    // behind the preview proxy the origin can point at a stale host where
    // the JSON 404s, which would hide every place name.
    const { readFile } = await import("node:fs/promises");
    const { existsSync } = await import("node:fs");
    const path = await import("node:path");
    const candidates = [
      path.join(process.cwd(), "public/geo"),
      path.join(process.cwd(), "apps/web/public/geo"),
      path.join(process.cwd(), "../../apps/web/public/geo"),
      path.join(__dirname, "../../../../../public/geo"),
    ];
    const root = candidates.find((candidate) => existsSync(path.join(candidate, "postcodes.json"))) ?? candidates[0];
    const file = async (name: string): Promise<Response> => {
      try {
        const raw = await readFile(path.join(root, name), "utf8");
        return new Response(raw, { headers: { "content-type": "application/json" } });
      } catch {
        return new Response("[]", { status: 404, headers: { "content-type": "application/json" } });
      }
    };
    const [divisions, districts, upazilas, cities, postcodes] = await Promise.all([
      file("divisions.json"), file("districts.json"), file("upazilas.json"), file("city-corporations.json"), file("postcodes.json"),
    ]);
    type Row = Record<string, unknown>;
    const rows = async (response: Response): Promise<Row[]> => (response.ok ? ((await response.json()) as Row[]) : []);
    const [divisionRows, districtRows, upazilaRows, cityRows, postcodeRows] = await Promise.all([
      rows(divisions), rows(districts), rows(upazilas), rows(cities), rows(postcodes),
    ]);
    const hit = postcodeRows.find((row) => String(row.postcode) === postcode);
    if (hit) {
      const district = districtRows.find((row) => row.id === hit.districtId) ?? null;
      const division = district ? divisionRows.find((row) => row.id === district.divisionId) ?? null : null;
      const upazila = hit.upazilaId ? upazilaRows.find((row) => row.id === hit.upazilaId) ?? null : null;
      const city = hit.cityCorporationId ? cityRows.find((row) => row.id === hit.cityCorporationId) ?? null : null;
      const text = (row: Row | null, key: string) => {
        const value = row?.[key];
        return typeof value === "string" && value.trim() ? value.trim() : null;
      };
      divisionName = text(division, "name");
      place = {
        postOffice: text(hit, "postOffice") ?? postcode,
        thana: text(hit, "thana"),
        area: text(hit, "thana"),
        district: text(district, "name"),
        division: divisionName,
        upazila: text(upazila, "name"),
        city: text(city, "name"),
      };
    }
  } catch {
    place = null;
  }

  const query = new URLSearchParams({ postcode });
  if (divisionName) query.set("division", divisionName);
  if (/^\d{1,18}$/.test(subtotalPaisa)) query.set("subtotalPaisa", subtotalPaisa);

  try {
    const [rateResponse, courierResponse] = await Promise.all([
      fetch(`${apiBase()}/customers/delivery-check?${query.toString()}`, { cache: "no-store" }),
      fetch(`${apiBase()}/delivery/postcode?${query.toString()}`, { cache: "no-store" }),
    ]);
    const ratePayload = (await rateResponse.json().catch(() => ({}))) as Record<string, unknown>;
    const courierPayload = (await courierResponse.json().catch(() => ({}))) as Record<string, unknown>;
    const couriers = Array.isArray(courierPayload.couriers) ? courierPayload.couriers : [];
    const numOrNull = (value: unknown) => {
      if (value === null || value === undefined || value === "") return null;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    };
    return NextResponse.json({
      postcode,
      found: place !== null,
      place,
      feePaisa: ratePayload.feePaisa ?? null,
      feePaisaBase: ratePayload.feePaisaBase ?? null,
      freeAboveSubtotalPaisa: ratePayload.freeAboveSubtotalPaisa ?? null,
      freeShippingApplied: Boolean(ratePayload.freeShippingApplied),
      minDays: numOrNull(ratePayload.minDays),
      maxDays: numOrNull(ratePayload.maxDays),
      cashOnDelivery: true,
      districts: 64,
      couriers,
    });
  } catch {
    return NextResponse.json(
      { message: "The delivery service is temporarily unavailable. Please try again." },
      { status: 503 },
    );
  }
}
