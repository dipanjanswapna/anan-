import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Admin Meta Ads proxy. Fixed allowlist to the admin/meta-ads API routes.
 * The company token is sent only in the connect body; it is never echoed.
 */
async function forward(request: NextRequest, context: Context, method: "GET" | "POST" | "PATCH" | "DELETE") {
  const { path } = await context.params;
  let upstreamPath: string | null = null;
  let search = "";

  if (path.length === 1 && path[0] === "overview" && method === "GET") upstreamPath = "/admin/meta-ads/overview";
  if (path.length === 1 && path[0] === "company-account" && (method === "GET" || method === "POST")) upstreamPath = "/admin/meta-ads/company-account";
  if (path.length === 2 && path[0] === "company-account" && path[1] === "test" && method === "POST") upstreamPath = "/admin/meta-ads/company-account/test";
  if (path.length === 2 && path[0] === "oauth" && path[1] === "start" && method === "POST") upstreamPath = "/admin/meta-ads/oauth/start";
  if (path.length === 1 && path[0] === "campaigns" && (method === "GET" || method === "POST")) {
    upstreamPath = "/admin/meta-ads/campaigns";
    if (method === "GET") {
      const allowed = new URLSearchParams();
      for (const key of ["approvalStatus", "ownerType", "status"]) {
        const value = request.nextUrl.searchParams.get(key);
        if (value) allowed.set(key, value);
      }
      const query = allowed.toString();
      search = query ? `?${query}` : "";
    }
  }
  if (path.length === 3 && path[0] === "campaigns" && idPattern.test(path[1]) && ["review", "activate", "pause", "sync"].includes(path[2]) && method === "POST") upstreamPath = `/admin/meta-ads/campaigns/${path[1]}/${path[2]}`;
  if (path.length === 1 && path[0] === "insights" && method === "GET") {
    upstreamPath = "/admin/meta-ads/insights";
    const campaignId = request.nextUrl.searchParams.get("campaignId");
    if (campaignId && idPattern.test(campaignId)) search = `?campaignId=${campaignId}`;
  }
  if (path.length === 2 && path[0] === "catalog" && path[1] === "sync" && method === "POST") upstreamPath = "/admin/meta-ads/catalog/sync";
  if (path.length === 1 && path[0] === "roas" && method === "GET") upstreamPath = "/admin/meta-ads/roas";

  if (!upstreamPath) return NextResponse.json({ message: "Not allowed." }, { status: 405 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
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
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}
export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
