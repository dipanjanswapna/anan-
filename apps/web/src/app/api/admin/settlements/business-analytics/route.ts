import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const url = new URL(`${apiBase()}/admin/settlements/business-analytics`);
    for (const name of ["from", "to"]) {
      const value = request.nextUrl.searchParams.get(name);
      if (value) url.searchParams.set(name, value);
    }
    const upstream = await proxyFetch(url, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Settlement service is temporarily unavailable." }, { status: 503 });
  }
}
