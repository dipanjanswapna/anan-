import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

async function forward(request: NextRequest, context: Context) {
  const { path } = await context.params;
  const method = request.method.toUpperCase();
  let upstreamPath: string | null = null;
  if (path.length === 1 && path[0] === "dashboard" && method === "GET") upstreamPath = "/rider/dashboard";
  if (path.length === 3 && path[0] === "assignments" && idPattern.test(path[1]) && path[2] === "status" && method === "PATCH") upstreamPath = `/rider/assignments/${path[1]}`;
  // Also accept /api/rider/assignments/:id style used by the dashboard buttons below.
  if (path.length === 2 && path[0] === "assignments" && idPattern.test(path[1]) && method === "PATCH") upstreamPath = `/rider/assignments/${path[1]}`;
  if (!upstreamPath) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Rider sign-in required." }, { status: 401 });
  let body: string | undefined;
  if (method !== "GET") {
    const raw = await request.text();
    if (raw.length > 8000) return NextResponse.json({ message: "Request is too large." }, { status: 413 });
    body = raw;
  }
  try {
    const upstream = await proxyFetch(`${apiBase()}${upstreamPath}`, {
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
    return NextResponse.json({ message: "Rider service unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: Context) {
  return forward(request, context);
}
export async function PATCH(request: NextRequest, context: Context) {
  return forward(request, context);
}
