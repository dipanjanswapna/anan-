import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
const safeSegment = (value: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(value);

async function forward(request: NextRequest, context: Context, method: "GET" | "POST" | "PATCH" | "DELETE") {
  const { path } = await context.params;
  if (!path?.length || !path.every(safeSegment)) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const key = path.join("/");
  const admin = key.startsWith("admin/");
  const isPublic = key.startsWith("public/");
  if (!admin && !isPublic) return NextResponse.json({ message: "Not found." }, { status: 404 });

  const token = request.cookies.get("anan_session")?.value;
  if (admin && !token) return NextResponse.json({ message: "Please sign in to the admin console." }, { status: 401 });
  // Public CMS reads are the same for every visitor. Cache them briefly at
  // the web layer so a page view does not hit the API's per-IP flood shield
  // for every announcement or navigation request.
  const publicGet = isPublic && method === "GET";
  const authToken = publicGet ? undefined : token;

  try {
    const url = new URL(`${apiBase()}/cms/${key}`);
    if (method === "GET") request.nextUrl.searchParams.forEach((value, name) => url.searchParams.set(name, value));
    const body = method === "GET" || method === "DELETE" ? undefined : await request.json().catch(() => ({}));
    const upstream = await proxyFetch(url, {
      method,
      headers: {
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(publicGet ? { next: { revalidate: 60 } } : { cache: "no-store" }),
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (publicGet && upstream.ok) {
      response.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    }
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "The content service is temporarily unavailable." }, { status: 503 });
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
