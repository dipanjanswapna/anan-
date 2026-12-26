import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { formatDateTime, formatTaka } from "@/lib/format";

export const metadata = { title: "My digital orders — ANAN", description: "Your ANAN digital purchases, codes and deliveries." , robots: { index: false, follow: false } };

const API = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

type Order = {
  id: string; orderNumber: string; status: string; totalPaisa: number; createdAt: string;
  items: { productName: string; planName: string; quantity: number; fulfillmentStatus: string }[];
};

export default async function DigitalOrdersPage() {
  const token = (await cookies()).get("anan_session")?.value;
  if (!token) redirect(`/login?next=${encodeURIComponent("/digital/orders")}`);
  const response = await serverFetch(`${API}/digital/orders`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  const orders = response?.ok ? ((await response.json()).orders ?? []) as Order[] : null;

  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <div className="mx-auto max-w-[860px] px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Link href="/digital" className="text-[11.5px] font-bold text-[#535766] hover:text-[#C21847]">← ANAN Digital</Link>
            <h1 className="mt-2 text-2xl font-extrabold tracking-[-.02em] text-[#282C3F]">My digital orders</h1>
            <p className="mt-1 text-xs text-[#5F636E]">Codes, downloads and operator deliveries linked to your account.</p>
          </div>
          <Link href="/digital/subscriptions" className="text-[11.5px] font-extrabold text-[#C21847] hover:underline">Subscriptions →</Link>
        </div>

        {orders === null ? (
          <p className="mt-6 rounded-[6px] border border-[#EAEAEC] bg-white p-6 text-sm text-[#535766]">Digital orders are temporarily unavailable. Please refresh in a moment.</p>
        ) : orders.length === 0 ? (
          <div className="mt-6 rounded-[6px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center">
            <p className="text-3xl">🧾</p>
            <p className="mt-3 font-extrabold text-[#282C3F]">No digital orders yet</p>
            <p className="mt-1 text-sm text-[#535766]">Gift cards, top-ups and downloads you buy will appear here.</p>
            <Link href="/digital" className="mt-5 inline-flex h-10 items-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-5 text-sm font-extrabold text-white">Browse digital products</Link>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {orders.map((order) => (
              <Link key={order.id} href={`/digital/orders/${order.id}`} className="block rounded-[6px] border border-[#EAEAEC] bg-white p-4 transition hover:border-[#FF3F6C]/40 hover:shadow-[0_10px_28px_rgba(40,44,63,.06)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-[#282C3F]">{order.orderNumber}</p>
                    <p className="mt-0.5 text-[11.5px] text-[#5F636E]">{formatDateTime(order.createdAt)}</p>
                  </div>
                  <span className="rounded-full bg-[#F5F5F6] px-3 py-1 text-[10px] font-extrabold uppercase tracking-[.05em] text-[#535766]">{order.status.replaceAll("_", " ")}</span>
                </div>
                <p className="mt-2 text-xs leading-5 text-[#535766]">
                  {order.items.map((item) => `${item.productName} · ${item.planName} × ${item.quantity}`).join(" | ")}
                </p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] text-[#5F636E]">{order.items.every((item) => item.fulfillmentStatus === "SUCCEEDED") ? "All items delivered" : "Delivery in progress"}</span>
                  <span className="text-sm font-extrabold text-[#282C3F]">{formatTaka(order.totalPaisa)}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
