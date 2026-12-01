import { NextRequest, NextResponse } from "next/server";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return NextResponse.json({ message: "Not found." }, { status: 404 });
  try {
    const upstream = await fetch(`${apiBase()}/social/media/${encodeURIComponent(id)}`, {
      redirect: "manual",
      cache: "no-store",
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("location");
      return location ? NextResponse.redirect(location) : NextResponse.json({ message: "Media not found." }, { status: 404 });
    }
    if (!upstream.ok) return NextResponse.json({ message: "Media not found." }, { status: upstream.status });
    const body = await upstream.arrayBuffer();
    return new NextResponse(body, {
      status: 200,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ message: "Media temporarily unavailable." }, { status: 503 });
  }
}
