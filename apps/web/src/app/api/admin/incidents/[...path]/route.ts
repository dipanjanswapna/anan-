import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

const allowed = (path: string[], method: string) => {
  if (path.length === 0) return method === "GET";
  if (path.length === 1) return method === "GET" || method === "PATCH";
  if (path.length === 2 && path[1] === "escalate") return method === "PATCH";
  if (path.length === 2 && path[1] === "recover") return method === "PATCH";
  if (path.length === 2 && path[1] === "resolve") return method === "PATCH";
  if (path.length === 2 && path[1] === "close") return method === "PATCH";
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
  const upstreamPath = path.map(encodeURIComponent).join("/");
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/incidents${upstreamPath ? `/${upstreamPath}` : ""}${suffix}`, {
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

export async function PATCH(request: NextRequest, context: Context) {
  return forward(request, context);
}
