import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ id: string }> };
const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function GET(_request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return new NextResponse(null, { status: 404 });
  try {
    const upstream = await fetch(`${apiBase()}/cms/public/media/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) return new NextResponse(null, { status: upstream.status });
    const headers = new Headers();
    for (const name of ["content-type", "content-length", "cache-control", "content-disposition", "x-content-type-options", "content-security-policy"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new NextResponse(upstream.body, { status: 200, headers });
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}
