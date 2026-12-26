import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

function target(request: NextRequest, path: string[]) {
  if (!path.length || path.some((segment) => !/^[a-zA-Z0-9_-]{1,64}$/.test(segment))) return null;
  const search = new URL(request.url).search;
  return `${apiBase()}/digital/${path.join("/")}${search}`;
}

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }, method: "GET" | "POST") {
  const { path } = await context.params;
  const url = target(request, path);
  if (!url) return NextResponse.json({ message: "Invalid digital product path." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  try {
    const body = method === "POST" ? await request.json().catch(() => ({})) : undefined;
    const upstream = await proxyFetch(url, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Digital store is temporarily unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "GET");
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return forward(request, context, "POST");
}
