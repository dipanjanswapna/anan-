import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;
type Method = "GET" | "POST" | "PATCH" | "DELETE";

function routeFor(path: string[], method: Method): string | null {
  const key = path.join("/");
  if (key === "conversations") return method === "GET" || method === "POST" ? "/chat/conversations" : null;
  if (key === "unread") return method === "GET" ? "/chat/unread" : null;
  if (key === "stream") return method === "GET" ? "/chat/stream" : null;
  if (key === "attachments") return method === "POST" ? "/chat/attachments" : null;
  if (path.length === 2 && path[0] === "attachments" && idPattern.test(path[1]) && method === "GET") {
    return `/chat/attachments/${path[1]}`;
  }
  if (path.length === 3 && path[0] === "messages" && idPattern.test(path[1]) && path[2] === "reactions" && method === "POST") {
    return `/chat/messages/${path[1]}/reactions`;
  }
  if (path[0] === "conversations" && idPattern.test(path[1] ?? "")) {
    if (path.length === 2 && (method === "GET" || method === "PATCH")) return `/chat/conversations/${path[1]}`;
    if (path.length === 3 && path[2] === "messages" && method === "POST") return `/chat/conversations/${path[1]}/messages`;
    if (path.length === 3 && path[2] === "read" && method === "POST") return `/chat/conversations/${path[1]}/read`;
    if (path.length === 3 && path[2] === "typing" && method === "POST") return `/chat/conversations/${path[1]}/typing`;
    if (path.length === 3 && path[2] === "reports" && method === "POST") return `/chat/conversations/${path[1]}/reports`;
    if (path.length === 3 && path[2] === "block" && (method === "GET" || method === "POST" || method === "DELETE")) {
      return `/chat/conversations/${path[1]}/block`;
    }
  }
  return null;
}

function allowedQuery(request: NextRequest) {
  const allowed = new URLSearchParams();
  for (const key of ["view", "search", "limit", "before"]) {
    const value = request.nextUrl.searchParams.get(key);
    if (value) allowed.set(key, value);
  }
  const query = allowed.toString();
  return query ? `?${query}` : "";
}

async function forward(request: NextRequest, context: Context, method: Method) {
  const { path } = await context.params;
  const upstreamPath = routeFor(path, method);
  if (!upstreamPath) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Please sign in to use marketplace chat." }, { status: 401 });

  try {
    if (path.length === 1 && path[0] === "stream") {
      const upstream = await fetch(`${apiBase()}${upstreamPath}`, {
        headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
        cache: "no-store",
      });
      if (!upstream.ok || !upstream.body) {
        const payload = await upstream.json().catch(() => ({ message: "Chat stream is unavailable." }));
        return NextResponse.json(payload, { status: upstream.status });
      }
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        },
      });
    }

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
      headers.set("cache-control", "private, max-age=120");
      return new Response(upstream.body, { status: upstream.status, headers });
    }

    const sendsBody = method === "POST" || method === "PATCH";
    const body = sendsBody ? await request.json().catch(() => undefined) : undefined;
    const upstream = await fetch(`${apiBase()}${upstreamPath}${method === "GET" ? allowedQuery(request) : ""}`, {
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
    return NextResponse.json({ message: "The chat service is temporarily unavailable." }, { status: 503 });
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
