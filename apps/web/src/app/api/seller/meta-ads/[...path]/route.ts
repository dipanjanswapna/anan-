import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Seller Meta Ads proxy. Fixed allowlist only: every path maps to the
 * signed-in seller's own routes on the API. Tokens travel only in the
 * request body to the API; they are never stored in a cookie or log here.
 */
async function forward(request: NextRequest, context: Context, method: "GET" | "POST" | "PATCH" | "DELETE") {
  const { path } = await context.params;
  let upstreamPath: string | null = null;
  let search = "";

  if (path.length === 1 && path[0] === "accounts" && (method === "GET" || method === "POST")) upstreamPath = "/sellers/me/meta-ads/accounts";
  if (path.length === 2 && path[0] === "accounts" && path[1] === "discover" && method === "POST") upstreamPath = "/sellers/me/meta-ads/accounts/discover";
  if (path.length === 2 && path[0] === "oauth" && path[1] === "start" && method === "POST") upstreamPath = "/sellers/me/meta-ads/oauth/start";
  if (path.length === 3 && path[0] === "accounts" && idPattern.test(path[1]) && path[2] === "test" && method === "POST") upstreamPath = `/sellers/me/meta-ads/accounts/${path[1]}/test`;
  if (path.length === 2 && path[0] === "accounts" && idPattern.test(path[1]) && (method === "PATCH" || method === "DELETE")) upstreamPath = `/sellers/me/meta-ads/accounts/${path[1]}`;
  if (path.length === 1 && path[0] === "products" && method === "GET") upstreamPath = "/sellers/me/meta-ads/products";
  if (path.length === 1 && path[0] === "campaigns" && (method === "GET" || method === "POST")) {
    upstreamPath = "/sellers/me/meta-ads/campaigns";
    if (method === "GET") {
      const allowed = new URLSearchParams();
      for (const key of ["status", "approvalStatus"]) {
        const value = request.nextUrl.searchParams.get(key);
        if (value) allowed.set(key, value);
      }
      const query = allowed.toString();
      search = query ? `?${query}` : "";
    }
  }
  if (path.length === 2 && path[0] === "campaigns" && idPattern.test(path[1]) && method === "PATCH") upstreamPath = `/sellers/me/meta-ads/campaigns/${path[1]}`;
  if (path.length === 2 && path[0] === "campaigns" && idPattern.test(path[1]) && method === "DELETE") upstreamPath = `/sellers/me/meta-ads/campaigns/${path[1]}`;
  if (path.length === 3 && path[0] === "campaigns" && idPattern.test(path[1]) && ["activate", "pause", "sync"].includes(path[2]) && method === "POST") upstreamPath = `/sellers/me/meta-ads/campaigns/${path[1]}/${path[2]}`;
  if (path.length === 2 && path[0] === "catalog" && path[1] === "sync" && method === "POST") upstreamPath = "/sellers/me/meta-ads/catalog/sync";

  if (!upstreamPath) return NextResponse.json({ message: "Not allowed." }, { status: 405 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Please sign in as a seller." }, { status: 401 });
  try {
    const sendsBody = method !== "GET";
    const body = sendsBody ? await request.json().catch(() => undefined) : undefined;
    const upstream = await proxyFetch(`${apiBase()}${upstreamPath}${search}`, {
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
    return NextResponse.json({ message: "The seller service is temporarily unavailable." }, { status: 503 });
  }
}
export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
