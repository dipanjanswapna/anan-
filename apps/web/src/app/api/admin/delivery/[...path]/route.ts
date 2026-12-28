import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

const allowed = (path: string[], method: string) => {
  if (path.length === 1 && path[0] === "overview") return method === "GET";
  if (path.length === 2 && path[0] === "settings") return method === "PATCH";
  // Hybrid delivery pricing: zone rates, free-delivery rules, shipments.
  if (path.length === 1 && path[0] === "rates") return method === "GET";
  if (path.length === 1 && path[0] === "charge-policy") return method === "GET" || method === "PATCH";
  if (path.length === 2 && path[0] === "rates") return method === "PATCH";
  if (path.length === 1 && path[0] === "promotions") return method === "GET" || method === "POST";
  if (path.length === 2 && path[0] === "promotions") return method === "PATCH";
  if (path.length === 1 && path[0] === "product-rules") return method === "POST";
  if (path.length === 1 && path[0] === "shipments") return method === "GET";
  if (path.length === 2 && path[0] === "shipments" && path[1] === "detail") return method === "GET";
  if (path.length === 2 && path[0] === "shipments" && path[1] === "assign") return method === "POST";
  if (path.length === 1 && path[0] === "finance-report") return method === "GET";
  if (path.length === 1 && path[0] === "seller-couriers") return method === "GET";
  // Delivery permission engine and seller account approval.
  if (path.length === 1 && path[0] === "permissions") return method === "GET";
  if (path.length === 2 && path[0] === "permissions" && path[1] === "global") return method === "PATCH";
  if (path.length === 3 && path[0] === "permissions" && path[1] === "providers") return method === "PATCH";
  if (path.length === 3 && path[0] === "permissions" && path[1] === "sellers") return method === "PUT";
  if (path.length === 1 && path[0] === "seller-accounts") return method === "GET";
  if (path.length === 3 && path[0] === "seller-accounts" && path[2] === "review") return method === "POST";
  // Phase 4: ANAN central Pathao account, token health and stores. The API
  // still enforces the Admin permission on every call.
  if (path[0] === "pathao" && path.length >= 2) return method === "GET" || method === "POST" || method === "PATCH";
  // R2: ANAN central RedX account, pickup stores and health.
  if (path[0] === "redx" && path.length >= 2) return method === "GET" || method === "POST" || method === "PATCH";
  // P3: ANAN central Paperfly account and health.
  if (path[0] === "paperfly" && path.length >= 2) return method === "GET" || method === "POST" || method === "PATCH";
  // Phase 1: ANAN central Steadfast account and health.
  if (path[0] === "steadfast" && path.length >= 2) return method === "GET" || method === "POST" || method === "PATCH";
  // Phase 2: verified destination to courier location mappings.
  if (path[0] === "location-mappings") return path.length === 1 ? method === "GET" || method === "POST" : path.length === 2 && (method === "PATCH" || method === "DELETE");
  // Pickup address Admin review queue.
  if (path[0] === "pickup-addresses") return (path.length === 1 && method === "GET") || (path.length === 3 && path[2] === "review" && method === "POST");
  if (path.length === 1 && path[0] === "cod-settlements") return method === "GET";
  if (path.length === 3 && path[0] === "cod-settlements" && path[2] === "reconcile") return method === "POST";
  if (path.length === 1 && path[0] === "exceptions") return method === "GET";
  if (path.length === 1 && path[0] === "booking-failures") return method === "GET";
  if (path[0] === "sundarban") return method === "GET" || method === "POST" || method === "PATCH";
  if (path.length === 1 && path[0] === "worker-health") return method === "GET";
  // Delivery management system: partner registry, money, shipment detail,
  // fee centre preview/history, auto-booking queue.
  if (path.length === 1 && path[0] === "partners") return method === "GET" || method === "POST";
  if (path.length === 2 && path[0] === "partners") return method === "PATCH" || method === "DELETE";
  if (path.length === 3 && path[0] === "partners" && path[2] === "test") return method === "POST";
  if (path.length === 1 && path[0] === "money") return method === "GET";
  if (path.length === 3 && path[0] === "shipments" && ["full", "label"].includes(path[2])) return method === "GET";
  if (path.length === 3 && path[0] === "shipments" && ["assign-manual", "mark", "override-rebook"].includes(path[2])) return method === "POST";
  if (path.length === 1 && path[0] === "fee-preview") return method === "POST";
  if (path.length === 1 && path[0] === "fee-history") return method === "GET";
  if (path.length === 2 && path[0] === "auto-booking" && path[1] === "process") return method === "POST";
  if (path.length === 1 && path[0] === "riders") return method === "GET" || method === "POST";
  if (path.length === 2 && path[0] === "riders") return method === "PATCH";
  return false;
};

async function forward(request: NextRequest, context: Context) {
  const { path } = await context.params;
  const method = request.method.toUpperCase();
  if (!allowed(path, method)) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  let body: string | undefined;
  if (method !== "GET") {
    const raw = await request.text();
    if (raw.length > 8_000) return NextResponse.json({ message: "Request is too large." }, { status: 413 });
    body = raw;
  }
  const query = request.nextUrl.searchParams.toString();
  const suffix = query ? `?${query}` : "";
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/delivery/${path.map(encodeURIComponent).join("/")}${suffix}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body,
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: Context) {
  return forward(request, context);
}

export async function POST(request: NextRequest, context: Context) {
  return forward(request, context);
}

export async function PATCH(request: NextRequest, context: Context) {
  return forward(request, context);
}

export async function PUT(request: NextRequest, context: Context) {
  return forward(request, context);
}

export async function DELETE(request: NextRequest, context: Context) {
  return forward(request, context);
}
