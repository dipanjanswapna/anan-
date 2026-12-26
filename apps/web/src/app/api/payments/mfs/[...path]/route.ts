import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

const isOrderPath = (path: string[]) => path.length === 2 && path[0] === "orders" && /^[A-Za-z0-9_-]{1,64}$/.test(path[1]);
const PUBLIC_GET = (path: string[]) => path.length === 1 && path[0] === "methods";
const CUSTOMER_GET = (path: string[]) => isOrderPath(path);
const CUSTOMER_POST = (path: string[]) => path.length === 1 && path[0] === "submit";
const PUBLIC_POST = (path: string[]) => path.length === 1 && path[0] === "webhook";

async function forward(request: NextRequest, context: Context) {
  const { path } = await context.params;
  const method = request.method.toUpperCase();
  const get = method === "GET";
  const allowed = get ? PUBLIC_GET(path) || CUSTOMER_GET(path) : CUSTOMER_POST(path) || PUBLIC_POST(path);
  if (!allowed) return NextResponse.json({ message: "Not found." }, { status: 404 });

  const headers: Record<string, string> = { "content-type": "application/json" };
  const token = request.cookies.get("anan_session")?.value;
  if (token) headers.authorization = `Bearer ${token}`;
  // The forwarder app sends its own shared secret; it is passed through as is.
  const inboundAuth = request.headers.get("authorization");
  if (inboundAuth) headers.authorization = inboundAuth;

  let body: string | undefined;
  if (!get) {
    const raw = await request.text();
    if (raw.length > 16_000) return NextResponse.json({ message: "Request is too large." }, { status: 413 });
    body = raw;
  }

  try {
    const upstream = await proxyFetch(`${apiBase()}/payments/mfs/${path.map(encodeURIComponent).join("/")}`, {
      method,
      headers,
      body,
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401 && token) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "The payment service is temporarily unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: Context) {
  return forward(request, context);
}

export async function POST(request: NextRequest, context: Context) {
  return forward(request, context);
}
