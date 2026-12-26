import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

function target(request: NextRequest, path: string[]) {
  if (!path.length || path.some((segment) => !/^[a-zA-Z0-9_-]{1,64}$/.test(segment))) return null;
  const search = new URL(request.url).search;
  return `${apiBase()}/admin/promotions/${path.join("/")}${search}`;
}

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }, method: "GET" | "POST" | "PATCH" | "DELETE") {
  const { path } = await context.params;
  const url = target(request, path);
  if (!url) return NextResponse.json({ message: "Invalid promotion admin path." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const body = method === "GET" || method === "DELETE" ? undefined : await request.json().catch(() => ({}));
    const upstream = await proxyFetch(url, {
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

export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "PATCH");
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "DELETE");
}
