import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

async function forward(request: NextRequest, context: Context, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE") {
  const { path } = await context.params;
  let upstreamPath: string | null = null;
  let search = "";

  if (path.length === 1 && path[0] === "dashboard" && method === "GET") upstreamPath = "/sellers/me/dashboard";
  if (path.length === 1 && path[0] === "orders" && method === "GET") {
    upstreamPath = "/sellers/me/orders";
    const allowed = new URLSearchParams();
    for (const key of ["status", "search", "page"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) allowed.set(key, value);
    }
    const query = allowed.toString();
    search = query ? `?${query}` : "";
  }
  if (path.length === 3 && path[0] === "orders" && idPattern.test(path[1]) && path[2] === "cancel" && method === "POST") {
    upstreamPath = `/sellers/me/orders/${path[1]}/cancel`;
  }
  if (path.length === 1 && path[0] === "returns" && method === "GET") upstreamPath = "/sellers/me/returns";
  if (path.length === 1 && path[0] === "finance" && method === "GET") upstreamPath = "/sellers/me/finance";
  if (path.length === 2 && path[0] === "finance" && path[1] === "splits" && method === "GET") upstreamPath = "/sellers/me/finance/splits";
  if (path.length === 2 && path[0] === "finance" && path[1] === "payouts" && method === "POST") upstreamPath = "/sellers/me/finance/payouts";
  if (path.length === 3 && path[0] === "finance" && path[1] === "notifications" && path[2] === "read" && method === "POST") {
    upstreamPath = "/sellers/me/finance/notifications/read";
  }
  if (path.length === 2 && path[0] === "returns" && idPattern.test(path[1]) && method === "PATCH") upstreamPath = `/sellers/me/returns/${path[1]}`;
  if (path.length === 3 && path[0] === "orders" && idPattern.test(path[1]) && ["accept", "reject", "ready"].includes(path[2]) && method === "POST") {
    upstreamPath = `/sellers/me/orders/${path[1]}/${path[2]}`;
  }
  if (path.length === 3 && path[0] === "orders" && idPattern.test(path[1]) && path[2] === "invoice" && method === "GET") {
    upstreamPath = `/sellers/me/orders/${path[1]}/invoice`;
  }
  if (path[0] === "delivery") {
    const allowed =
      (path.length === 2 && path[1] === "couriers" && method === "GET") ||
      (path.length === 2 && path[1] === "identifiers" && ["GET", "PATCH"].includes(method)) ||
      (path[0] === "delivery" && path[1] === "sundarban") ||
      (path.length === 2 && path[1] === "courier-accounts" && ["GET", "POST"].includes(method)) ||
      (path.length === 2 && path[1] === "courier-preferences" && ["GET", "PUT"].includes(method)) ||
      (path.length === 2 && path[1] === "pickup-addresses" && ["GET", "POST"].includes(method)) ||
      (path.length === 2 && path[1] === "pathao-locations" && method === "GET") ||
      (path.length === 2 && path[1] === "pickup-batches" && ["GET", "POST"].includes(method)) ||
      (path.length === 3 && path[1] === "pickup-batches" && path[2] === "eligible" && method === "GET") ||
      (path.length === 4 && path[1] === "pickup-batches" && idPattern.test(path[2]) && path[3] === "handover" && method === "PATCH") ||
      (path.length === 3 && path[1] === "courier-accounts" && idPattern.test(path[2]) && method === "DELETE") ||
      (path.length >= 4 && path[1] === "courier-accounts" && path[2] === "redx" && method === "GET") ||
      (path.length === 4 && path[1] === "courier-accounts" && path[2] === "redx" && path[3] === "charge-quote" && method === "POST") ||
      (path.length === 4 && path[1] === "courier-accounts" && path[2] === "redx" && path[3] === "pickup-stores" && method === "POST") ||
      (path.length === 4 && path[1] === "courier-accounts" && idPattern.test(path[2]) && path[3] === "test" && method === "POST") ||
      (path.length === 2 && path[1] === "free-rules" && ["GET", "POST"].includes(method)) ||
      (path.length === 2 && path[1] === "charge-setting" && ["GET", "PATCH"].includes(method)) ||
      (path.length === 3 && path[1] === "free-rules" && idPattern.test(path[2]) && method === "PATCH") ||
      (path.length === 3 && path[1] === "pickup-addresses" && idPattern.test(path[2]) && method === "PATCH") ||
      (path.length === 3 && path[1] === "pickup-addresses" && idPattern.test(path[2]) && method === "DELETE") ||
      (path.length === 4 && path[1] === "pickup-addresses" && idPattern.test(path[2]) && path[3] === "default" && method === "POST") ||
      (path.length === 3 && path[1] === "orders" && idPattern.test(path[2]) && method === "GET") ||
      (path.length === 2 && path[1] === "failed-deliveries" && method === "GET") ||
      (path.length === 2 && path[1] === "cod-settlements" && method === "GET") ||
      (path.length === 2 && path[1] === "return-shipments" && method === "GET") ||
      (path.length === 3 && path[1] === "return-shipments" && idPattern.test(path[2]) && method === "PATCH") ||
      (path.length === 4 && path[1] === "orders" && idPattern.test(path[2]) && ["book", "cancel-booking", "refresh-status"].includes(path[3]) && method === "POST") ||
      (path.length === 3 && path[1] === "orders" && path[2] === "bulk-book" && method === "POST") ||
      (path.length === 4 && path[1] === "orders" && idPattern.test(path[2]) && path[3] === "booking-history" && method === "GET") ||
      (path.length === 4 && path[1] === "orders" && idPattern.test(path[2]) && path[3] === "delivery-failure" && method === "POST") ||
      (path.length === 4 && path[1] === "orders" && idPattern.test(path[2]) && path[3] === "retry-delivery" && method === "POST") ||
      // Delivery management system: dashboard, partners, shipments, fee
      // preview, own-integration status, RedX pickup stores.
      (path.length === 2 && ["dashboard", "own-integration"].includes(path[1]) && method === "GET") ||
      (path.length === 2 && path[1] === "fee-preview" && method === "POST") ||
      (path.length === 2 && path[1] === "partners" && ["GET", "POST"].includes(method)) ||
      (path.length === 3 && path[1] === "partners" && idPattern.test(path[2]) && ["PATCH", "DELETE"].includes(method)) ||
      (path.length === 4 && path[1] === "partners" && idPattern.test(path[2]) && path[3] === "test" && method === "POST") ||
      (path.length === 3 && path[1] === "shipments" && idPattern.test(path[2]) && method === "GET") ||
      (path.length === 4 && path[1] === "shipments" && idPattern.test(path[2]) && path[3] === "label" && method === "GET") ||
      (path.length === 4 && path[1] === "shipments" && idPattern.test(path[2]) && ["assign-manual", "mark", "override-rebook", "auto-book"].includes(path[3]) && method === "POST") ||
      (path.length === 4 && path[1] === "shipments" && idPattern.test(path[2]) && path[3] === "redx-track" && method === "GET") ||
      (path.length === 4 && path[1] === "shipments" && idPattern.test(path[2]) && path[3] === "redx-parcel" && method === "PATCH") ||
      (path.length === 3 && path[1] === "redx" && path[2] === "areas" && method === "GET") ||
      (path.length === 3 && path[1] === "redx" && path[2] === "pickup-stores" && ["GET", "POST"].includes(method)) ||
      (path.length === 4 && path[1] === "redx" && path[2] === "pickup-stores" && path[3] === "live" && method === "GET") ||
      (path.length === 4 && path[1] === "redx" && path[2] === "pickup-stores" && idPattern.test(path[3]) && method === "GET") ||
      (path.length === 5 && path[1] === "redx" && path[2] === "pickup-stores" && idPattern.test(path[3]) && path[4] === "default" && method === "POST");
    if (!allowed) return NextResponse.json({ message: "Not allowed." }, { status: 405 });
    if (["dashboard", "own-integration", "fee-preview", "partners", "shipments", "redx"].includes(path[1])) {
      upstreamPath = `/sellers/me/delivery/${path.slice(1).map(encodeURIComponent).join("/")}`;
      const allowedQuery = new URLSearchParams();
      for (const key of ["districtName", "postCode"]) {
        const value = request.nextUrl.searchParams.get(key);
        if (value) allowedQuery.set(key, value);
      }
      const query = allowedQuery.toString();
      search = query ? `?${query}` : "";
    }
    else if (path.length === 2) upstreamPath = `/sellers/me/delivery/${path[1]}`;
    else if (path[1] === "free-rules") upstreamPath = `/sellers/me/delivery/free-rules/${path[2]}`;
    else if (path[1] === "pickup-addresses") upstreamPath = `/sellers/me/delivery/pickup-addresses/${path[2]}${path[3] === "default" ? "/default" : ""}`;
    else if (path[1] === "pathao-locations") upstreamPath = "/sellers/me/delivery/pathao-locations";
    else if (path[1] === "pickup-batches") upstreamPath = path.length === 2 ? "/sellers/me/delivery/pickup-batches" : path.length === 3 ? `/sellers/me/delivery/pickup-batches/${path[2]}` : `/sellers/me/delivery/pickup-batches/${path[2]}/${path[3]}`;
    else if (path[1] === "courier-accounts" && path[2] === "redx") upstreamPath = `/sellers/me/delivery/courier-accounts/redx/${path.slice(3).join("/")}`;
    else if (path[1] === "courier-accounts") upstreamPath = `/sellers/me/delivery/courier-accounts/${path[2]}${path[3] === "test" ? "/test" : ""}`;
    else if (path[1] === "return-shipments") upstreamPath = `/sellers/me/delivery/return-shipments/${path[2]}`;
    else if (path.length === 3 && path[1] === "orders") upstreamPath = path[2] === "bulk-book" ? "/sellers/me/delivery/orders/bulk-book" : `/sellers/me/delivery/orders/${path[2]}/courier-options`;
    else upstreamPath = `/sellers/me/delivery/orders/${path[2]}/${path[3]}`;
  }

  if (path[0] === "preorders") {
    const allowed =
      (path.length === 1 && method === "GET") ||
      (path.length === 2 && ["summary", "change-requests"].includes(path[1] ?? "") && method === "GET") ||
      (path.length === 3 && path[1] === "products" && idPattern.test(path[2]) && ["GET", "PUT"].includes(method)) ||
      (path.length === 3 && idPattern.test(path[1]) && ["close", "confirm-stock", "allocate", "start-fulfillment", "complete", "date-change"].includes(path[2] ?? "") && method === "POST") ||
      (path.length === 4 && path[1] === "reservations" && idPattern.test(path[2]) && ["payment", "cancel", "fulfil"].includes(path[3] ?? "") && method === "POST");
    if (!allowed) return NextResponse.json({ message: "Not allowed." }, { status: 405 });
    upstreamPath = `/sellers/me/${path.join("/")}`;
  }

  if (path.length === 1 && path[0] === "products") {
    if (method === "GET" || method === "POST") {
      upstreamPath = "/sellers/me/products";
      const allowed = new URLSearchParams();
      for (const key of ["search", "status", "page", "limit"]) {
        const value = request.nextUrl.searchParams.get(key);
        if (value) allowed.set(key, value);
      }
      const query = allowed.toString();
      search = query ? `?${query}` : "";
    }
  }
  if (path.length === 2 && path[0] === "products" && path[1] === "duplicates" && method === "GET") {
    upstreamPath = "/sellers/me/products/duplicates";
    const allowed = new URLSearchParams();
    for (const key of ["name", "excludeId"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) allowed.set(key, value);
    }
    const query = allowed.toString();
    search = query ? `?${query}` : "";
  }
  if (path.length === 2 && path[0] === "products" && path[1] === "export" && method === "GET") {
    upstreamPath = "/sellers/me/products/export";
  } else if (path.length === 2 && path[0] === "products" && path[1] === "import" && method === "POST") {
    upstreamPath = "/sellers/me/products/import";
  } else if (path.length === 2 && path[0] === "products" && idPattern.test(path[1]) && (method === "GET" || method === "PATCH" || method === "DELETE")) {
    upstreamPath = `/sellers/me/products/${path[1]}`;
  }
  if (path.length === 3 && path[0] === "products" && idPattern.test(path[1]) && ["submit", "archive", "restore"].includes(path[2]) && method === "POST") {
    upstreamPath = `/sellers/me/products/${path[1]}/${path[2]}`;
  }
  if (path.length === 3 && path[0] === "products" && idPattern.test(path[1]) && ["changelog", "versions"].includes(path[2]) && method === "GET") {
    upstreamPath = `/sellers/me/products/${path[1]}/${path[2]}`;
  }
  if (path.length === 5 && path[0] === "products" && idPattern.test(path[1]) && path[2] === "versions" && /^\d{1,9}$/.test(path[3]) && path[4] === "restore" && method === "POST") {
    upstreamPath = `/sellers/me/products/${path[1]}/versions/${path[3]}/restore`;
  }

  if (path[0] === "store" && path.every((segment) => idPattern.test(segment))) {
    const allowed =
      (path.length === 1 && ["GET", "PATCH"].includes(method)) ||
      (path.length === 2 && ["policies", "verification", "collections", "announcements"].includes(path[1]) && ["GET", "POST"].includes(method)) ||
      (path.length === 2 && ["policies", "media"].includes(path[1]) && ["PUT", "POST"].includes(method)) ||
      (path.length === 2 && ["reviews", "followers", "analytics"].includes(path[1]) && method === "GET") ||
      (path.length === 3 && ["collections", "announcements"].includes(path[1]) && ["PATCH", "DELETE"].includes(method)) ||
      (path.length === 4 && path[1] === "reviews" && path[3] === "reply" && ["POST", "DELETE"].includes(method));
    if (!allowed) return NextResponse.json({ message: "Not allowed." }, { status: 405 });
    upstreamPath = `/sellers/me/store/${path.slice(1).join("/")}`;
  }

  if (!upstreamPath) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Please sign in as a seller." }, { status: 401 });
  try {
    const sendsBody = method !== "GET";
    const body = sendsBody ? await request.json().catch(() => undefined) : undefined;
    const upstream = await proxyFetch(`${apiBase()}${upstreamPath}${search}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "The seller service is temporarily unavailable." }, { status: 503 });
  }
}
export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const PUT = (request: NextRequest, context: Context) => forward(request, context, "PUT");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
