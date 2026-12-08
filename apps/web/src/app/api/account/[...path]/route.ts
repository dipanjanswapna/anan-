import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

interface RouteMatch {
  upstreamPath: string;
  methods: Method[];
}

const ALLOWED_QUERY = new Set([
  "page",
  "limit",
  "search",
  "status",
  "variantId",
  "sort",
  "from",
  "to",
]);

function allowedQuery(request: NextRequest): string {
  const allowed = new URLSearchParams();
  for (const key of ALLOWED_QUERY) {
    const value = request.nextUrl.searchParams.get(key);
    if (value !== null && value !== "") allowed.set(key, value);
  }
  const query = allowed.toString();
  return query ? `?${query}` : "";
}

function matchRoute(path: string[], method: Method): string | null {
  // me
  if (path.length === 1 && path[0] === "me") {
    if (method === "GET" || method === "PATCH" || method === "DELETE") return "/customers/me";
    return null;
  }
  // me/loyalty, wallet, coupons
  if (path.length === 2 && path[0] === "me" && path[1] === "loyalty" && method === "GET") return "/customers/me/loyalty";
  if (path.length === 2 && path[0] === "me" && path[1] === "wallet" && method === "GET") return "/customers/me/wallet";
  if (path.length === 2 && path[0] === "me" && path[1] === "coupons" && method === "GET") return "/customers/me/coupons";
  // addresses
  if (path.length === 2 && path[0] === "me" && path[1] === "addresses") {
    if (method === "GET" || method === "POST") return "/customers/me/addresses";
    return null;
  }
  if (path.length === 3 && path[0] === "me" && path[1] === "addresses" && idPattern.test(path[2])) {
    if (method === "PATCH" || method === "DELETE") return `/customers/me/addresses/${path[2]}`;
    return null;
  }
  // cart
  if (path.length === 2 && path[0] === "me" && path[1] === "cart" && method === "GET") return "/customers/me/cart";
  if (path.length === 4 && path[0] === "me" && path[1] === "cart" && path[2] === "items" && idPattern.test(path[3])) {
    if (method === "POST" || method === "PATCH") return `/customers/me/cart/items/${path[3]}`;
    if (method === "DELETE") return `/customers/me/cart/items/${path[3]}`;
    return null;
  }
  // wishlist
  if (path.length === 2 && path[0] === "me" && path[1] === "wishlist" && method === "GET") return "/customers/me/wishlist";
  if (path.length === 3 && path[0] === "me" && path[1] === "wishlist" && idPattern.test(path[2])) {
    if (method === "POST" || method === "DELETE") return `/customers/me/wishlist/${path[2]}`;
    return null;
  }
  // checkout
  if (path.length === 2 && path[0] === "me" && path[1] === "checkout" && method === "POST") return "/customers/me/checkout";
  if (path.length === 3 && path[0] === "me" && path[1] === "checkout" && path[2] === "quote" && method === "POST") return "/customers/me/checkout/quote";
  // orders
  if (path.length === 2 && path[0] === "me" && path[1] === "orders" && method === "GET") return "/customers/me/orders";
  if (path.length === 3 && path[0] === "me" && path[1] === "orders" && idPattern.test(path[2])) {
    if (method === "GET") return `/customers/me/orders/${path[2]}`;
    if (method === "POST") return `/customers/me/orders/${path[2]}/cancel`;
    return null;
  }
  if (path.length === 5 && path[0] === "me" && path[1] === "orders" && path[2] === "seller-orders" && idPattern.test(path[3]) && path[4] === "returns" && method === "POST") {
    return `/customers/me/orders/seller-orders/${path[3]}/returns`;
  }
  // followed stores
  if (path.length === 2 && path[0] === "me" && path[1] === "followed-stores" && method === "GET") return "/customers/me/followed-stores";
  if (path.length === 3 && path[0] === "me" && path[1] === "followed-stores" && idPattern.test(path[2])) {
    if (method === "POST" || method === "DELETE") return `/customers/me/followed-stores/${path[2]}`;
    return null;
  }
  return null;
}

function isSameOriginRequest(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function noStoreHeaders(): Record<string, string> {
  return { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache" };
}

function personal(response: NextResponse): NextResponse {
  const headers = noStoreHeaders();
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  response.headers.set("Vary", "Cookie");
  return response;
}

async function forward(request: NextRequest, context: Context, method: Method) {
  if (!isSameOriginRequest(request)) {
    return personal(NextResponse.json({ message: "Cross-site request rejected." }, { status: 403 }));
  }

  const { path } = await context.params;
  const upstreamPath = matchRoute(path, method);
  if (!upstreamPath) {
    return personal(NextResponse.json({ message: "Not found." }, { status: 404 }));
  }

  const token = request.cookies.get("anan_session")?.value;
  if (!token) {
    return personal(NextResponse.json({ message: "Please sign in to continue." }, { status: 401 }));
  }

  try {
    const sendsBody = method === "POST" || method === "PATCH" || method === "PUT";
    let body: unknown = undefined;
    if (sendsBody) {
      const raw = await request.text();
      if (raw.length > 1_000_000) {
        return personal(NextResponse.json({ message: "Request body too large." }, { status: 413 }));
      }
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          return personal(NextResponse.json({ message: "Invalid JSON body." }, { status: 400 }));
        }
      }
    }

    const query = method === "GET" || method === "DELETE" ? allowedQuery(request) : "";

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    let upstream: Response;
    try {
      upstream = await fetch(`${apiBase()}${upstreamPath}${query}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      return personal(NextResponse.json({ message: "Upstream redirect not allowed." }, { status: 502 }));
    }

    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return personal(response);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return personal(NextResponse.json({ message: "The account service timed out." }, { status: 504 }));
    }
    return personal(NextResponse.json({ message: "The account service is temporarily unavailable." }, { status: 503 }));
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const PUT = (request: NextRequest, context: Context) => forward(request, context, "PUT");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
