import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

/**
 * Same-origin proxy for the panel module. Only two namespaces exist:
 * /api/panel/admin/*  -> API /admin/panel/*
 * /api/panel/seller/* -> API /sellers/me/panel/*
 * The session cookie becomes the Bearer token; the API enforces roles.
 */
async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const [scope, ...rest] = path;
  if ((scope !== "admin" && scope !== "seller") || !rest.length || rest.some((seg) => seg === "..")) {
    return NextResponse.json({ message: "Not found." }, { status: 404 });
  }
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Sign-in required." }, { status: 401 });
  const upstreamPath = scope === "admin" ? `/admin/panel/${rest.join("/")}` : `/sellers/me/panel/${rest.join("/")}`;
  const query = request.nextUrl.searchParams.toString();
  try {
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const upstream = await proxyFetch(`${apiBase()}${upstreamPath}${query ? `?${query}` : ""}`, {
      method: request.method,
      headers: { authorization: `Bearer ${token}`, ...(hasBody ? { "content-type": "application/json" } : {}) },
      body: hasBody ? await request.text() : undefined,
      cache: "no-store",
    });
    const contentType = upstream.headers.get("content-type") ?? "";
    if (contentType.includes("text/csv")) {
      return new NextResponse(await upstream.text(), {
        status: upstream.status,
        headers: {
          "content-type": contentType,
          "content-disposition": upstream.headers.get("content-disposition") ?? "attachment",
        },
      });
    }
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Panel service unavailable." }, { status: 503 });
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
