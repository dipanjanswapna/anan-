import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const limit = request.nextUrl.searchParams.get("limit");
  const query = limit && /^\d{1,3}$/.test(limit) ? `?limit=${limit}` : "";
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/settlements/money-split/export${query}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!upstream.ok) {
      const payload = await upstream.json().catch(() => ({}));
      const response = NextResponse.json(payload, { status: upstream.status });
      if (upstream.status === 401) response.cookies.delete("anan_session");
      return response;
    }
    const csv = await upstream.text();
    const filename = upstream.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "money-split.csv";
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ message: "Money split export is temporarily unavailable." }, { status: 503 });
  }
}
