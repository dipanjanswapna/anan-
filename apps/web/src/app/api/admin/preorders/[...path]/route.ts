import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

async function forward(request: NextRequest, context: Context, method: "GET" | "PATCH" | "POST") {
  const { path } = await context.params;
  let upstreamPath: string | null = null;
  if (path.length === 0 && method === "GET") upstreamPath = "/admin/preorders";
  if (path.length === 2 && idPattern.test(path[0]) && path[1] === "review" && method === "PATCH") {
    upstreamPath = `/admin/preorders/${path[0]}/review`;
  }
  if (path.length === 3 && path[0] === "reservations" && idPattern.test(path[1]) && path[2] === "cancel" && method === "POST") {
    upstreamPath = `/admin/preorders/reservations/${path[1]}/cancel`;
  }
  if (path.length === 1 && ["change-requests", "refunds"].includes(path[0] ?? "") && method === "GET") {
    upstreamPath = `/admin/preorders/${path[0]}`;
  }
  if (path.length === 2 && path[0] === "change-requests" && idPattern.test(path[1] ?? "") && method === "PATCH") {
    upstreamPath = `/admin/preorders/change-requests/${path[1]}`;
  }
  if (path.length === 2 && path[0] === "refunds" && idPattern.test(path[1] ?? "") && method === "PATCH") {
    upstreamPath = `/admin/preorders/refunds/${path[1]}`;
  }
  if (path.length === 3 && path[0] === "refunds" && idPattern.test(path[1] ?? "") && path[2] === "gateway-refund" && method === "POST") {
    upstreamPath = `/admin/preorders/refunds/${path[1]}/gateway-refund`;
  }
  if (!upstreamPath) return NextResponse.json({ message: "Not found." }, { status: 404 });

  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const body = method === "GET" ? undefined : await request.json().catch(() => undefined);
    const upstream = await proxyFetch(`${apiBase()}${upstreamPath}`, {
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
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
