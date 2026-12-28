import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { DigitalCode } from "@/components/digital-code";
import { formatDateTime, formatTaka } from "@/lib/format";

export const metadata = { title: "Digital order — ANAN", description: "Your ANAN digital order and delivery details." , robots: { index: false, follow: false } };

const API = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

type Delivery = { id: string; type: string; note: string | null; code: string | null; createdAt: string };
type Item = {
  id: string; productSlug: string; productName: string; planName: string; quantity: number; unitPricePaisa: number; lineTotalPaisa: number;
  input: Record<string, unknown> | null; fulfillmentStatus: string; attempts: number; lastError: string | null; providerRef: string | null;
  deliveredAt: string | null; deliveryMode: string; instructions: string | null; downloadUrl: string | null; deliveries: Delivery[];
};
type Order = {
  id: string; orderNumber: string; status: string; paymentMethod: string; paymentReference: string | null; paidAt: string | null;
  subtotalPaisa: number; totalPaisa: number; createdAt: string; updatedAt: string; items: Item[];
};

const statusCopy: Record<string, { label: string; tone: string; body: string }> = {
  PENDING_PAYMENT: { label: "Awaiting payment verification", tone: "bg-[#FFF7E6] text-[#a86a00]", body: "Your order is reserved. Complete payment using the instructions ANAN gives you for this order number; delivery starts only after staff verify the payment reference manually." },
  PAID: { label: "Paid", tone: "bg-[#EEF4FF] text-[#3155a6]", body: "Payment verified. Fulfilment is starting." },
  QUEUED: { label: "Queued", tone: "bg-[#EEF4FF] text-[#3155a6]", body: "Your order is in the fulfilment queue." },
  PROCESSING: { label: "Processing", tone: "bg-[#EEF4FF] text-[#3155a6]", body: "ANAN is delivering this order now." },
  DELIVERED: { label: "Delivered", tone: "bg-[#E9F8F3] text-[#0b6b56]", body: "Delivery is complete. Keep your code or download link private." },
  PARTIALLY_DELIVERED: { label: "Partially delivered", tone: "bg-[#FFF7E6] text-[#a86a00]", body: "Part of your order is delivered; the rest is still being handled." },
  REQUIRES_REVIEW: { label: "Under review", tone: "bg-[#FFF7E6] text-[#a86a00]", body: "ANAN is reviewing this order manually. You will see the result here." },
  FAILED: { label: "Failed", tone: "bg-[#FFF0F4] text-[#d92c52]", body: "Delivery failed. An ANAN operator will review it for a retry or a manual refund record." },
  REFUND_PENDING: { label: "Refund pending", tone: "bg-[#FFF7E6] text-[#a86a00]", body: "A refund is under manual review. ANAN does not move refund money automatically; keep the reference you are given." },
  REFUNDED: { label: "Refunded", tone: "bg-[#F5F5F6] text-[#535766]", body: "This order was refunded and no further delivery will be made." },
  CANCELLED: { label: "Cancelled", tone: "bg-[#F5F5F6] text-[#535766]", body: "This order was cancelled." },
};

export default async function DigitalOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const placed = (Array.isArray(query.placed) ? query.placed[0] : query.placed) === "1";
  const token = (await cookies()).get("anan_session")?.value;
  if (!token) redirect(`/login?next=${encodeURIComponent(`/digital/orders/${id}`)}`);

  const response = await fetch(`${API}/digital/orders/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(8000),
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  }).catch(() => null);
  if (!response || response.status === 404) {
    return (
      <main className="min-h-screen bg-[#fcfbfe]"><SiteHeader />
        <div className="mx-auto max-w-[720px] px-4 py-16 text-center">
          <p className="text-4xl">🔍</p>
          <h1 className="mt-3 text-xl font-extrabold text-[#282C3F]">Digital order not found</h1>
          <p className="mt-2 text-sm text-[#535766]">This order does not belong to your account.</p>
          <Link href="/digital/orders" className="mt-5 inline-flex h-10 items-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-5 text-sm font-extrabold text-white">My digital orders</Link>
        </div>
      </main>
    );
  }
  if (!response.ok) {
    return (
      <main className="min-h-screen bg-[#fcfbfe]"><SiteHeader />
        <div className="mx-auto max-w-[720px] px-4 py-16 text-center text-sm text-[#535766]">Your order could not be loaded right now. Please refresh in a moment.</div>
      </main>
    );
  }
  const order = ((await response.json()).order ?? null) as Order | null;
  if (!order) redirect("/digital/orders");
  const meta = statusCopy[order.status] ?? { label: order.status, tone: "bg-[#F5F5F6] text-[#535766]", body: "" };
  const inputLabels: Record<string, string> = { player_id: "Player ID", server: "Server / Region", region: "Region", contact_email: "Contact email", duration: "Duration", note: "Order note" };

  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <div className="mx-auto max-w-[900px] px-4 py-8 sm:px-6">
        {placed && (
          <div className="mb-4 rounded-[4px] border border-[#B8E6D9] bg-[#F2FBF8] px-4 py-3 text-sm font-semibold text-[#0b6b56]">
            Order placed. It is now awaiting payment verification — nothing is delivered from the browser.
          </div>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link href="/digital/orders" className="text-[11.5px] font-bold text-[#535766] hover:text-[#C21847]">← All digital orders</Link>
            <h1 className="mt-2 text-2xl font-extrabold tracking-[-.02em] text-[#282C3F]">Order {order.orderNumber}</h1>
            <p className="mt-1 text-xs text-[#5F636E]">Placed {formatDateTime(order.createdAt)} · Last update {formatDateTime(order.updatedAt)}</p>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-[11px] font-extrabold ${meta.tone}`}>{meta.label}</span>
        </div>

        <div className="mt-4 rounded-[6px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-sm font-extrabold text-[#282C3F]">{meta.label}</p>
          <p className="mt-1 text-xs leading-5 text-[#535766]">{meta.body}</p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-[#535766]">
            <span>Payment: <b className="text-[#282C3F]">{order.paymentMethod}</b></span>
            <span>Reference: <b className="text-[#282C3F]">{order.paymentReference ?? "to be verified"}</b></span>
            <span>Total: <b className="text-[#282C3F]">{formatTaka(order.totalPaisa)}</b></span>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {order.items.map((item) => (
            <section key={item.id} className="rounded-[6px] border border-[#EAEAEC] bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/digital/${item.productSlug}`} className="text-sm font-extrabold text-[#282C3F] hover:text-[#C21847]">{item.productName}</Link>
                  <p className="mt-0.5 text-xs text-[#535766]">{item.planName} · Qty {item.quantity} · {formatTaka(item.lineTotalPaisa)}</p>
                </div>
                <span className="rounded-[3px] bg-[#F5F5F6] px-2 py-1 text-[10px] font-extrabold uppercase tracking-[.05em] text-[#535766]">{item.fulfillmentStatus.replaceAll("_", " ")}</span>
              </div>

              {item.input && Object.keys(item.input).length > 0 && (
                <dl className="mt-3 grid gap-x-6 gap-y-1 text-[11.5px] sm:grid-cols-2">
                  {Object.entries(item.input).map(([key, value]) => (
                    <div key={key} className="flex gap-1">
                      <dt className="text-[#5F636E]">{inputLabels[key] ?? key}:</dt>
                      <dd className="font-semibold text-[#282C3F]">{String(value)}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {item.deliveries.length > 0 && (
                <div className="mt-3 space-y-3">
                  {item.deliveries.map((delivery) => (
                    <div key={delivery.id} className="rounded-[4px] border border-[#EAEAEC] bg-[#FCFBFE] p-3">
                      <p className="text-[10px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">{delivery.type} delivery · {formatDateTime(delivery.createdAt)}</p>
                      {delivery.code && <DigitalCode code={delivery.code} />}
                      {delivery.note && (
                        <p className="mt-2 break-words text-xs leading-5 text-[#535766]">
                          {/^https?:\/\//.test(delivery.note)
                            ? <a href={delivery.note} target="_blank" rel="noreferrer" className="font-extrabold text-[#C21847] underline">Open your download</a>
                            : delivery.note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!item.deliveries.length && item.fulfillmentStatus !== "SUCCEEDED" && (
                <p className="mt-3 rounded-[4px] bg-[#FCFBFE] px-3 py-2 text-[11.5px] text-[#5F636E]">
                  {item.fulfillmentStatus === "MANUAL_REVIEW" || order.status === "REQUIRES_REVIEW"
                    ? "An ANAN operator is handling this item. The delivery reference will appear here."
                    : "Nothing is delivered yet. Delivery begins only after payment verification."}
                </p>
              )}
              {item.lastError && ["FAILED", "MANUAL_REVIEW"].includes(item.fulfillmentStatus) && (
                <p className="mt-2 text-[11px] text-[#a86a00]">{item.lastError}</p>
              )}
              {item.instructions && <p className="mt-3 border-t border-[#EAEAEC] pt-2 text-[11px] leading-5 text-[#5F636E]">{item.instructions}</p>}
            </section>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[6px] border border-[#EAEAEC] bg-white p-4 text-xs text-[#535766]">
          <span>Need help with this order? Include <b className="text-[#282C3F]">{order.orderNumber}</b> when you contact support.</span>
          <Link href="/help" className="font-extrabold text-[#C21847] hover:underline">Help centre</Link>
          <Link href="/digital" className="ml-auto font-extrabold text-[#C21847] hover:underline">Continue shopping →</Link>
        </div>
      </div>
    </main>
  );
}
