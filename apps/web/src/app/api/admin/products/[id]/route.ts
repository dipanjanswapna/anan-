import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

type Context = { params: Promise<{ id: string }> };

async function forward(request: NextRequest, context: Context, method: "GET" | "PATCH") {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ message: "Invalid product id." }, { status: 400 });
  try {
    const body = method === "PATCH" ? await request.json().catch(() => ({})) : undefined;
    const upstream = await proxyFetch(`${apiBase()}/admin/products/${id}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(method === "PATCH" ? { "content-type": "application/json" } : {}),
      },
      ...(method === "PATCH" ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}

export async function GET(request: NextRequest, context: Context) {
  return forward(request, context, "GET");
}

export async function PATCH(request: NextRequest, context: Context) {
  return forward(request, context, "PATCH");
}
