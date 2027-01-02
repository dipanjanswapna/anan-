import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const ACTIONS = new Set(["customer-confirm", "dispute", "resend-pin", "verify-pin"]);
async function handle(request: NextRequest, context: { params: Promise<{ sellerOrderId: string; action: string }> }, method: string) {
  const { sellerOrderId, action } = await context.params;
  if (method === "POST" && !ACTIONS.has(action)) return NextResponse.json({ message: "Invalid action." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "সাইন ইন করুন। / Sign in required." }, { status: 401 });
  try {
    const upstream = await proxyFetch(`${apiBase()}/delivery-confirmation/${encodeURIComponent(sellerOrderId)}${method === "POST" ? `/${action}` : ""}`, {
      method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: method === "POST" ? JSON.stringify(await request.json().catch(() => ({}))) : undefined, cache: "no-store",
    });
    return NextResponse.json(await upstream.json().catch(() => ({})), { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "সেবা এখন পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।" }, { status: 503 });
  }
}
export async function GET(request: NextRequest, context: { params: Promise<{ sellerOrderId: string; action: string }> }) { return handle(request, context, "GET"); }
export async function POST(request: NextRequest, context: { params: Promise<{ sellerOrderId: string; action: string }> }) { return handle(request, context, "POST"); }
