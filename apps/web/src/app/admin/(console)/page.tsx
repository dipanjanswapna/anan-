import type { Metadata } from "next";
import Link from "next/link";
import { AdminLiveQueues } from "@/components/admin-live-queues";
import { AdminQuickActions } from "@/components/admin-quick-actions";
import {
  ArrowRight, BadgePercent, Bell, Crown, LayoutTemplate, PackageCheck, RotateCcw, ShieldCheck,
  ShoppingBag, Sparkles, Store, Truck, Wallet,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Admin console — ANAN",
  description: "ANAN operations console for product review, orders, returns and seller applications.",
  robots: { index: false, follow: false },
};

const decisions = [
  {
    href: "/admin/products",
    title: "Product review",
    detail: "Approve or reject seller listings before they reach the public catalogue.",
    action: "Review listings",
    icon: PackageCheck,
  },
  {
    href: "/admin/seller-applications",
    title: "Seller applications",
    detail: "Review new store applications and provision approved sellers.",
    action: "Review applications",
    icon: Store,
  },
  {
    href: "/admin/seller-onboarding",
    title: "Seller onboarding",
    detail: "Turn seller applications on or off and set capacity limits.",
    action: "Manage onboarding",
    icon: Store,
  },
  {
    href: "/admin/returns",
    title: "Returns & disputes",
    detail: "Confirm returned items and record verified external refunds.",
    action: "Open returns",
    icon: RotateCcw,
  },
];

const monitoring = [
  {
    href: "/admin/orders",
    title: "Orders",
    detail: "Follow customer orders and seller-level fulfilment.",
    icon: ShoppingBag,
  },
  {
    href: "/admin/membership",
    title: "Membership",
    detail: "Loyalty tiers and members who may need attention.",
    icon: Crown,
  },
  {
    href: "/admin/notifications",
    title: "Notifications",
    detail: "Operational alerts for reviews, applications and returns.",
    icon: Bell,
  },
  {
    href: "/admin/social",
    title: "Social moderation",
    detail: "Approve community posts, comments and reported content.",
    icon: Sparkles,
  },
];

const running = [
  {
    href: "/admin/promotions",
    title: "Pricing & promotions",
    detail: "Platform coupons, offer rules and redemption checks.",
    icon: BadgePercent,
  },
  {
    href: "/admin/delivery",
    title: "Delivery settings",
    detail: "Courier switches, rates, free-delivery rules and seller couriers.",
    icon: Truck,
  },
  {
    href: "/admin/settlements",
    title: "Seller settlements",
    detail: "Payouts, holds and seller money movement.",
    icon: Wallet,
  },
  {
    href: "/admin/commission",
    title: "Commission",
    detail: "ANAN's share: default rate, store rates and scheduled changes.",
    icon: BadgePercent,
  },
  {
    href: "/admin/cms",
    title: "Central CMS",
    detail: "Hero slides, pages, blog posts and announcements.",
    icon: LayoutTemplate,
  },
];

export default function AdminHomePage() {
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Operations</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">
            Marketplace control centre
          </h1>
          <p className="mt-1.5 max-w-xl text-[12.5px] leading-6 text-[#535766]">
            Review what sellers submit, keep orders moving and protect the trust shoppers place in ANAN.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[10px] font-bold uppercase tracking-[.08em] text-[#535766]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#03A685]" aria-hidden /> Live API data
        </span>
      </header>

      <section className="overflow-hidden rounded-[4px] bg-[#282C3F] text-white">
        <div className="flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/15 bg-white/5 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.15em] text-white/70">
              <ShieldCheck size={11} aria-hidden /> Staff workspace
            </span>
            <h2 className="mt-3 text-[22px] font-extrabold leading-tight tracking-[-.02em] sm:text-[26px]">
              Start where a shopper is waiting.
            </h2>
            <p className="mt-2 max-w-xl text-[12px] leading-6 text-white/65">
              Every review is a shopper decision in progress. Clear the product and image queues first, then check
              returns and seller applications before they age.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link
              href="/admin/products"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-5 text-[11px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C]"
            >
              Product review <ArrowRight size={14} aria-hidden />
            </Link>
            <Link
              href="/admin/orders"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[4px] border border-white/25 px-5 text-[11px] font-bold uppercase tracking-[.06em] text-white transition hover:border-white"
            >
              Orders
            </Link>
          </div>
        </div>
        <div className="grid border-t border-white/10 sm:grid-cols-3">
          {[
            ["Listings", "Every seller product is approved before it appears."],
            ["Images", "Photography is reviewed separately from the listing."],
            ["Refunds", "Only verified external payouts are recorded."],
          ].map(([title, detail]) => (
            <div key={title} className="border-white/10 px-6 py-4 sm:border-l sm:first:border-l-0">
              <p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#FF8FA6]">{title}</p>
              <p className="mt-1 text-[11px] leading-5 text-white/60">{detail}</p>
            </div>
          ))}
        </div>
      </section>

      <AdminLiveQueues />

      <AdminQuickActions />

      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-extrabold text-[#282C3F]">Needs a decision</h2>
            <p className="mt-0.5 text-[11.5px] text-[#535766]">Queues that only a staff member can clear.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {decisions.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group flex min-h-[148px] flex-col rounded-[4px] border border-[#EAEAEC] bg-white p-5 transition hover:-translate-y-0.5 hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,.07)]"
            >
              <div className="flex items-start justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#C21847]">
                  <item.icon size={18} aria-hidden />
                </span>
                <ArrowRight size={16} className="text-[#D4D5D9] transition group-hover:translate-x-0.5 group-hover:text-[#C21847]" aria-hidden />
              </div>
              <h3 className="mt-3.5 text-[13.5px] font-extrabold text-[#282C3F]">{item.title}</h3>
              <p className="mt-1 text-[11.5px] leading-5 text-[#535766]">{item.detail}</p>
              <span className="mt-auto pt-3 text-[10px] font-bold uppercase tracking-[.08em] text-[#C21847]">{item.action}</span>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-[16px] font-extrabold text-[#282C3F]">Keep an eye on</h2>
          <p className="mt-0.5 text-[11.5px] text-[#535766]">Read-only views for monitoring the marketplace.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {monitoring.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group flex flex-col rounded-[4px] border border-[#EAEAEC] bg-white p-4 transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,.07)]"
            >
              <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-[#F5F5F6] text-[#282C3F] transition group-hover:bg-[#FFF0F4] group-hover:text-[#C21847]">
                <item.icon size={15} aria-hidden />
              </span>
              <h3 className="mt-3 text-[12.5px] font-extrabold text-[#282C3F]">{item.title}</h3>
              <p className="mt-1 text-[11px] leading-5 text-[#535766]">{item.detail}</p>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-[16px] font-extrabold text-[#282C3F]">Run the marketplace</h2>
          <p className="mt-0.5 text-[11.5px] text-[#535766]">Settings and tools for prices, delivery, payouts and content.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {running.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group flex flex-col rounded-[4px] border border-[#EAEAEC] bg-white p-4 transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,.07)]"
            >
              <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-[#F5F5F6] text-[#282C3F] transition group-hover:bg-[#FFF0F4] group-hover:text-[#C21847]">
                <item.icon size={15} aria-hidden />
              </span>
              <h3 className="mt-3 text-[12.5px] font-extrabold text-[#282C3F]">{item.title}</h3>
              <p className="mt-1 text-[11px] leading-5 text-[#535766]">{item.detail}</p>
            </Link>
          ))}
        </div>
      </section>

      <p className="flex items-start gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-4 py-3 text-[11px] leading-5 text-[#535766]">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[#03A685]" aria-hidden />
        Access is verified on every request by the API using your session cookie. If a page reports a sign-in error,
        your session may have expired —{" "}
        <Link href="/admin/login" className="font-bold text-[#C21847] underline underline-offset-2">sign in again</Link>.
      </p>
    </div>
  );
}
