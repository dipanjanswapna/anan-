import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

async function forward(request: NextRequest, context: { params: Promise<{ id: string }> }, method: "PATCH" | "POST" | "DELETE") {
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ message: "Invalid coupon id." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Please sign in as a seller." }, { status: 401 });
  const path = method === "POST" ? `/sellers/me/promotions/${id}/status` : `/sellers/me/promotions/${id}`;
  if (method === "DELETE") {
    try {
      const upstream = await proxyFetch(`${apiBase()}/sellers/me/promotions/${id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${token}` },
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
  try {
    const body = await request.json().catch(() => undefined);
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

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return forward(request, context, "PATCH");
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return forward(request, context, "POST");
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return forward(request, context, "DELETE");
}
