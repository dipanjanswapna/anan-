import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { formatDateTime, formatTaka } from "@/lib/format";
import { capabilityCopy } from "@/lib/capability-copy";
import { getPlatformOverview } from "@/lib/platform";

export const metadata = { title: "My subscriptions — ANAN", description: "Track your ANAN digital subscriptions, renewals and expiry dates." , robots: { index: false, follow: false } };

const API = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

type Subscription = {
  id: string;
  status: "ACTIVE" | "EXPIRING" | "CANCELLED" | "EXPIRED";
  autoRenew: boolean;
  startsAt: string;
  expiresAt: string;
  durationDays: number;
  pricePaisa: number;
  cancelledAt: string | null;
  product: { nameEn: string; slug: string };
  plan: { name: string } | null;
  orderNumber: string;
  renewals: { id: string; status: string; amountPaisa: number; periodEnd: string; createdAt: string }[];
};

const tone: Record<Subscription["status"], string> = {
  ACTIVE: "bg-[#E9F8F3] text-[#0b6b56]",
  EXPIRING: "bg-[#FFF7E6] text-[#a86a00]",
  CANCELLED: "bg-[#F5F5F6] text-[#535766]",
  EXPIRED: "bg-[#FFF0F4] text-[#d92c52]",
};

export default async function SubscriptionsPage() {
  const token = (await cookies()).get("anan_session")?.value;
  if (!token) redirect(`/login?next=${encodeURIComponent("/digital/subscriptions")}`);
  const response = await serverFetch(`${API}/digital/subscriptions`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  const subscriptions = response?.ok ? ((await response.json()).subscriptions ?? []) as Subscription[] : null;
  const platform = await getPlatformOverview();
  const subscriptionsText = capabilityCopy(
    platform,
    "digital.subscriptions",
    "Renewals are recorded only after staff verify payment; no automatic renewal charge is made.",
  );

  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <div className="mx-auto max-w-[860px] px-4 py-8 sm:px-6">
        <Link href="/digital" className="text-[11.5px] font-bold text-[#535766] hover:text-[#C21847]">← ANAN Digital</Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-.02em] text-[#282C3F]">My subscriptions</h1>
            <p className="mt-1 text-xs text-[#5F636E]">Plan term, renewal history and expiry for every recurring digital purchase.</p>
          </div>
          <Link href="/digital/orders" className="text-[11.5px] font-extrabold text-[#C21847] hover:underline">View digital orders →</Link>
        </div>

        {subscriptions === null ? (
          <p className="mt-6 rounded-[6px] border border-[#EAEAEC] bg-white p-6 text-sm text-[#535766]">Subscriptions are temporarily unavailable. Please refresh in a moment.</p>
        ) : subscriptions.length === 0 ? (
          <div className="mt-6 rounded-[6px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center">
            <p className="text-3xl">🗓️</p>
            <p className="mt-3 font-extrabold text-[#282C3F]">No subscriptions yet</p>
            <p className="mt-1 text-sm text-[#535766]">Recurring products you buy appear here with their expiry and renewal history.</p>
            <Link href="/digital" className="mt-5 inline-flex h-10 items-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-5 text-sm font-extrabold text-white">Browse digital products</Link>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {subscriptions.map((subscription) => (
              <article key={subscription.id} className="rounded-[6px] border border-[#EAEAEC] bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Link href={`/digital/${subscription.product.slug}`} className="text-sm font-extrabold text-[#282C3F] hover:text-[#C21847]">{subscription.product.nameEn}</Link>
                    <p className="mt-0.5 text-[11.5px] text-[#5F636E]">{subscription.plan?.name ?? "Plan"} · {subscription.orderNumber}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[.05em] ${tone[subscription.status]}`}>{subscription.status}</span>
                </div>
                <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                  <div><p className="text-[10px] font-extrabold uppercase tracking-[.06em] text-[#5F636E]">Started</p><p className="mt-0.5 font-semibold text-[#282C3F]">{formatDateTime(subscription.startsAt)}</p></div>
                  <div><p className="text-[10px] font-extrabold uppercase tracking-[.06em] text-[#5F636E]">Expires</p><p className="mt-0.5 font-semibold text-[#282C3F]">{formatDateTime(subscription.expiresAt)}</p></div>
                  <div><p className="text-[10px] font-extrabold uppercase tracking-[.06em] text-[#5F636E]">Renewal price</p><p className="mt-0.5 font-semibold text-[#282C3F]">{formatTaka(subscription.pricePaisa)} / {subscription.durationDays} days</p></div>
                </div>
                <p className="mt-3 rounded bg-[#FCFBFE] px-2 py-1.5 text-[11px] text-[#535766]">
                  {subscription.status === "CANCELLED"
                    ? `Cancelled${subscription.cancelledAt ? ` on ${formatDateTime(subscription.cancelledAt)}` : ""}. Delivered access is not revoked by ANAN.`
                    : subscription.autoRenew
                      ? "Auto-renew consent is recorded, but no automatic charge is made: ANAN staff verify each renewal payment before extending the term."
                      : "No auto-renew. Renewal is arranged manually and recorded after staff verify payment."}
                </p>
                {subscription.renewals.length > 0 && (
                  <div className="mt-2">
                    <p className="text-[10px] font-extrabold uppercase tracking-[.06em] text-[#5F636E]">Renewal history</p>
                    <div className="mt-1 space-y-1">
                      {subscription.renewals.map((renewal) => (
                        <p key={renewal.id} className="text-[11px] text-[#535766]">{formatDateTime(renewal.createdAt)} · {formatTaka(renewal.amountPaisa)} · {renewal.status} · valid to {formatDateTime(renewal.periodEnd)}</p>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <p className="mt-5 rounded-[4px] border border-[#EAEAEC] bg-white px-4 py-3 text-[11px] leading-5 text-[#535766]">
          {subscriptionsText} ANAN never asks for your ChatGPT, Claude or Gemini password, and shared accounts are not sold. Need to change or cancel a renewal? <Link href="/help" className="font-extrabold text-[#C21847] hover:underline">Contact support</Link> with your order number.
        </p>
      </div>
    </main>
  );
}
