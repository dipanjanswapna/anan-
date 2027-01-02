import type { Metadata } from "next";
import Link from "next/link";
import { AdminLiveQueues } from "@/components/admin-live-queues";
import { AdminDashboardPanel } from "@/components/panel/admin-pages";
import { AdminQuickActions } from "@/components/admin-quick-actions";
import {
  AlertTriangle, ArrowRight, BadgePercent, Bell, Crown, LayoutTemplate, PackageCheck, RotateCcw, ShieldCheck,
  ShoppingBag, Sparkles, Store, Truck, Wallet,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Admin console — ANAN",
  description: "ANAN operations console for product review, orders, returns and seller applications.",
  robots: { index: false, follow: false },
};

const decisions = [
  { href: "/admin/products", title: "Product review", detail: "Approve or reject seller listings before they reach the public catalogue.", action: "Review listings", icon: PackageCheck },
  { href: "/admin/seller-applications", title: "Seller applications", detail: "Review new store applications and provision approved sellers.", action: "Review applications", icon: Store },
  { href: "/admin/seller-onboarding", title: "Seller onboarding", detail: "Turn seller applications on or off and set capacity limits.", action: "Manage onboarding", icon: Store },
  { href: "/admin/returns", title: "Returns & disputes", detail: "Confirm returned items and record verified external refunds.", action: "Open returns", icon: RotateCcw },
];

const monitoring = [
  { href: "/admin/orders", title: "Orders", detail: "Follow customer orders and seller-level fulfilment.", icon: ShoppingBag },
  { href: "/admin/membership", title: "Membership", detail: "Loyalty tiers and members who may need attention.", icon: Crown },
  { href: "/admin/notifications", title: "Notifications", detail: "Operational alerts for reviews, applications and returns.", icon: Bell },
  { href: "/admin/incidents", title: "Incidents", detail: "Failure investigations, recovery state and escalation.", icon: AlertTriangle },
  { href: "/admin/recovery-jobs", title: "Recovery jobs", detail: "Durable recovery queue for retry and verification work.", icon: RotateCcw },
  { href: "/admin/social", title: "Social moderation", detail: "Approve community posts, comments and reported content.", icon: Sparkles },
];

const running = [
  { href: "/admin/promotions", title: "Pricing & promotions", detail: "Platform coupons, offer rules and redemption checks.", icon: BadgePercent },
  { href: "/admin/delivery", title: "Delivery settings", detail: "Courier switches, rates, free-delivery rules and seller couriers.", icon: Truck },
  { href: "/admin/settlements", title: "Seller settlements", detail: "Payouts, holds and seller money movement.", icon: Wallet },
  { href: "/admin/commission", title: "Commission", detail: "ANAN's share: default rate, store rates and scheduled changes.", icon: BadgePercent },
  { href: "/admin/cms", title: "Central CMS", detail: "Hero slides, pages, blog posts and announcements.", icon: LayoutTemplate },
];

export default function AdminHomePage() {
  return (
    <div className="compact-page space-y-4">
      <header className="compact-header">
        <div>
          <span className="compact-eyebrow">Operations</span>
          <h1 className="compact-title">Marketplace control centre</h1>
          <p className="compact-sub">Review what sellers submit, keep orders moving and protect the trust shoppers place in ANAN.</p>
        </div>
        <span className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-2.5 text-[10px] font-bold uppercase tracking-[.08em] text-[#535766]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#03A685]" aria-hidden /> Live API data
        </span>
      </header>

      <section className="compact-card flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <p className="text-[11.5px] leading-5 text-[#535766]">
          <span className="font-bold text-[#282C3F]">Start where a shopper is waiting.</span>{" "}
          Listings are approved before they appear. Images are reviewed separately. Only verified external refunds are recorded.
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Link href="/admin/products" className="compact-btn compact-btn-primary">Product review <ArrowRight size={12} aria-hidden /></Link>
          <Link href="/admin/orders" className="compact-btn">Orders</Link>
        </div>
      </section>

      <AdminDashboardPanel />

      <AdminLiveQueues />

      <AdminQuickActions />

      <section>
        <div className="mb-2 flex items-end justify-between gap-2">
          <div>
            <h2 className="compact-section-title">Needs a decision</h2>
            <p className="text-[11.5px] text-[#535766]">Queues that only a staff member can clear.</p>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {decisions.map((item) => (
            <Link key={item.href} href={item.href} className="compact-card group flex flex-col p-3 transition hover:border-[#D4D5D9]">
              <div className="flex items-start justify-between">
                <span className="grid h-7 w-7 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#C21847]">
                  <item.icon size={14} aria-hidden />
                </span>
                <ArrowRight size={14} className="text-[#D4D5D9] transition group-hover:translate-x-0.5 group-hover:text-[#C21847]" aria-hidden />
              </div>
              <h3 className="mt-2 text-[12.5px] font-extrabold text-[#282C3F]">{item.title}</h3>
              <p className="mt-0.5 text-[11px] leading-4 text-[#535766]">{item.detail}</p>
              <span className="mt-auto pt-2 text-[10px] font-bold uppercase tracking-[.06em] text-[#C21847]">{item.action}</span>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="min-w-0">
          <div className="mb-2">
            <h2 className="compact-section-title">Keep an eye on</h2>
            <p className="text-[11.5px] text-[#535766]">Read-only views for monitoring the marketplace.</p>
          </div>
          <div className="compact-card divide-y divide-[#F1F1F3] overflow-hidden">
            {monitoring.map((item) => (
              <Link key={item.href} href={item.href} className="group flex items-center gap-2.5 px-3 py-2 transition hover:bg-[#FAFAFB]">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-[#F5F5F6] text-[#282C3F] transition group-hover:bg-[#FFF0F4] group-hover:text-[#C21847]">
                  <item.icon size={14} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-bold text-[#282C3F]">{item.title}</span>
                  <span className="block truncate text-[11px] text-[#535766]">{item.detail}</span>
                </span>
                <ArrowRight size={13} className="shrink-0 text-[#D4D5D9] group-hover:text-[#C21847]" aria-hidden />
              </Link>
            ))}
          </div>
        </section>

        <section className="min-w-0">
          <div className="mb-2">
            <h2 className="compact-section-title">Run the marketplace</h2>
            <p className="text-[11.5px] text-[#535766]">Settings and tools for prices, delivery, payouts and content.</p>
          </div>
          <div className="compact-card divide-y divide-[#F1F1F3] overflow-hidden">
            {running.map((item) => (
              <Link key={item.href} href={item.href} className="group flex items-center gap-2.5 px-3 py-2 transition hover:bg-[#FAFAFB]">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-[#F5F5F6] text-[#282C3F] transition group-hover:bg-[#FFF0F4] group-hover:text-[#C21847]">
                  <item.icon size={14} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-bold text-[#282C3F]">{item.title}</span>
                  <span className="block truncate text-[11px] text-[#535766]">{item.detail}</span>
                </span>
                <ArrowRight size={13} className="shrink-0 text-[#D4D5D9] group-hover:text-[#C21847]" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      </div>

      <p className="flex items-start gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[11px] leading-5 text-[#535766]">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-[#03A685]" aria-hidden />
        Access is verified on every request by the API using your session cookie. If a page reports a sign-in error, your session may have expired —{" "}
        <Link href="/admin/login" className="font-bold text-[#C21847] underline underline-offset-2">sign in again</Link>.
      </p>
    </div>
  );
}
