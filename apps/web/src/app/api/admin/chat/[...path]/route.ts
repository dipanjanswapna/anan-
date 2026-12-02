import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;
type Method = "GET" | "PATCH";

function routeFor(path: string[], method: Method): string | null {
  const key = path.join("/");
  if (key === "stats") return method === "GET" ? "/chat/admin/stats" : null;
  if (key === "reports") return method === "GET" ? "/chat/admin/reports" : null;
  if (path.length === 2 && path[0] === "reports" && idPattern.test(path[1]) && (method === "GET" || method === "PATCH")) {
    return `/chat/admin/reports/${path[1]}`;
  }
  if (path.length === 2 && path[0] === "attachments" && idPattern.test(path[1]) && method === "GET") {
    return `/chat/admin/attachments/${path[1]}`;
  }
  return null;
}

async function forward(request: NextRequest, context: Context, method: Method) {
  const { path } = await context.params;
  const upstreamPath = routeFor(path, method);
  if (!upstreamPath) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "An administrator session is required." }, { status: 401 });

  try {
    if (path.length === 2 && path[0] === "attachments" && method === "GET") {
      const upstream = await fetch(`${apiBase()}${upstreamPath}`, {
        headers: {
          authorization: `Bearer ${token}`,
          ...(request.headers.get("range") ? { range: request.headers.get("range")! } : {}),
        },
        cache: "no-store",
      });
      if (!upstream.ok) {
        const payload = await upstream.json().catch(() => ({ message: "Attachment not found." }));
        return NextResponse.json(payload, { status: upstream.status });
      }
      const headers = new Headers();
      for (const key of ["content-type", "content-length", "content-range", "accept-ranges", "content-disposition", "x-content-type-options", "content-security-policy"]) {
        const value = upstream.headers.get(key);
        if (value) headers.set(key, value);
      }
      headers.set("cache-control", "private, no-store");
      return new Response(upstream.body, { status: upstream.status, headers });
    }

    const body = method === "PATCH" ? await request.json().catch(() => undefined) : undefined;
    const query = method === "GET" && path[0] === "reports" && path.length === 1
      ? request.nextUrl.search
      : "";
    const upstream = await fetch(`${apiBase()}${upstreamPath}${query}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "The chat moderation service is temporarily unavailable." }, { status: 503 });
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
