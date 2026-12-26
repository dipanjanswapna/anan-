import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

const routes: Record<string, { path: string; methods: string[] }> = {
  offers: { path: "/promotions/offers", methods: ["GET"] },
  wallet: { path: "/promotions/wallet", methods: ["GET"] },
  "wallet/collect": { path: "/promotions/wallet/collect", methods: ["POST"] },
  quote: { path: "/promotions/quote", methods: ["POST"] },
};

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }, method: string) {
  const { path } = await context.params;
  const key = path.join("/");
  const walletCodeId = path.length === 2 && path[0] === "wallet" ? path[1] : null;
  const route =
    routes[key] ??
    (walletCodeId && /^[a-zA-Z0-9_-]{1,64}$/.test(walletCodeId)
      ? { path: `/promotions/wallet/${walletCodeId}`, methods: ["DELETE"] }
      : null);
  if (!route || !route.methods.includes(method)) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Please sign in to continue." }, { status: 401 });
  try {
    const hasBody = method === "POST";
    const body = hasBody ? await request.json().catch(() => ({})) : undefined;
    const upstream = await proxyFetch(`${apiBase()}${route.path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Promotion service is temporarily unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "GET");
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "POST");
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "DELETE");
}
