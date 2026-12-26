import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function GET() {
  try {
    const upstream = await proxyFetch(`${apiBase()}/seller-onboarding/public-config`, { cache: "no-store" });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "Seller onboarding service unavailable." }, { status: 503 });
  }
}
