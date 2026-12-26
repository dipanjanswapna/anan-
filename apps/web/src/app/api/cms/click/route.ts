import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
const safeId = (value: string | null) => (value && /^[a-z0-9]{1,64}$/i.test(value) ? value : "");
const safeType = (value: string | null) => (value && /^[a-z]{3,20}$/i.test(value) ? value : "");

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const type = safeType(params.get("type"));
  const id = safeId(params.get("id"));
  const requested = params.get("to") ?? "/";
  const target = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/";
  if (type && id) {
    await proxyFetch(`${apiBase()}/cms/public/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entityType: type, entityId: id, event: "CLICK", path: request.nextUrl.pathname }),
      cache: "no-store",
    }).catch(() => undefined);
  }
  return NextResponse.redirect(new URL(target, request.url), 302);
}
