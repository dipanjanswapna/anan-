import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

async function proxy(request: NextRequest, method: string, subpath: string) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const sp = request.nextUrl.searchParams.toString();
    const url = `${apiBase()}/media/assets/${subpath}${sp ? `?${sp}` : ""}`;
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    let body: BodyInit | undefined;
    let streaming = false;
    if (method !== "GET" && method !== "DELETE") {
      const ct = request.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        body = JSON.stringify(await request.json());
        headers["content-type"] = "application/json";
      } else {
        if (ct) headers["content-type"] = ct;
        const contentLength = request.headers.get("content-length");
        if (contentLength) headers["content-length"] = contentLength;
        if (request.body) {
          body = request.body as unknown as BodyInit;
          streaming = true;
        }
      }
    }
    const init: RequestInit & { duplex?: "half" } = { method, headers, body, cache: "no-store" };
    // Node fetch needs duplex: "half" when the body is a stream.
    if (streaming) init.duplex = "half";
    const upstream = await fetch(url, init);
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Media service unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return proxy(request, "GET", path.join("/"));
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return proxy(request, "POST", path.join("/"));
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return proxy(request, "PATCH", path.join("/"));
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return proxy(request, "DELETE", path.join("/"));
}
