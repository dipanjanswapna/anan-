import { proxyFetch } from "@/lib/proxy-fetch";
import { NextResponse } from "next/server";
import { noStoreHeaders } from "@/lib/same-origin";

export async function GET() {
  const apiBase = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
  try {
    const upstream = await proxyFetch(`${apiBase}/auth/sms-policy`, { cache: "no-store" });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status, headers: noStoreHeaders() });
  } catch {
    return NextResponse.json(
      { smsOtpEnabled: false, smsProviderConfigured: false },
      { status: 200, headers: noStoreHeaders() },
    );
  }
}
