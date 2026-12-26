import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

async function forward(request: NextRequest, path: string, method: "GET" | "POST" | "PATCH") {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Please sign in as a seller." }, { status: 401 });
  try {
    const body = method === "GET" ? undefined : await request.json().catch(() => undefined);
    const upstream = await proxyFetch(`${apiBase()}${path}`, {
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
    return NextResponse.json({ message: "Seller coupon service is temporarily unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest) {
  const view = request.nextUrl.searchParams.get("view");
  if (view === "products") return forward(request, "/sellers/me/promotions/products", "GET");
  if (view === "analytics") return forward(request, "/sellers/me/promotions/analytics", "GET");
  return forward(request, "/sellers/me/promotions", "GET");
}

export async function POST(request: NextRequest) {
  return forward(request, "/sellers/me/promotions", "POST");
}
