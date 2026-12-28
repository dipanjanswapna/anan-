"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity, AlertTriangle, BadgePercent, Bell, CalendarClock, ChevronRight, CreditCard, Crown, FolderTree, LayoutDashboard, LogOut, Menu, MonitorSmartphone,
  LayoutTemplate, MessageSquare, Package, PackageCheck, Plus, RotateCcw, ShieldCheck, ShoppingBag, Sparkles,
  Star, Store, Ticket, Truck, Wallet, X, ShieldAlert, Megaphone, KeyRound,
} from "lucide-react";
import { canAccessWorkspace } from "./workspace-access";

export type WorkspaceApp = "admin" | "seller";

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };
type NavGroup = { label: string; items: NavItem[] };

const navigation: Record<WorkspaceApp, NavGroup[]> = {
  admin: [
    { label: "Overview", items: [{ href: "/admin", label: "Operations", icon: LayoutDashboard, exact: true }] },
    {
      label: "Marketplace",
      items: [
        { href: "/admin/categories", label: "Category management", icon: FolderTree },
        { href: "/admin/products", label: "Product review", icon: PackageCheck },
        { href: "/admin/tools", label: "AI tools", icon: Sparkles },
        { href: "/admin/preorders", label: "Pre-order control", icon: CalendarClock },
        { href: "/admin/chat", label: "Chat moderation", icon: MessageSquare },
        { href: "/admin/reviews", label: "Review moderation", icon: Star },
        { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
        { href: "/admin/returns", label: "Returns & disputes", icon: RotateCcw },
      ],
    },
    {
      label: "Digital commerce",
      items: [
        { href: "/admin/digital", label: "Digital control center", icon: Ticket },
        { href: "/admin/promotions", label: "Pricing & promotions", icon: BadgePercent },
      ],
    },
    {
      label: "People & partners",
      items: [
        { href: "/admin/seller-applications", label: "Seller applications", icon: Store },
        { href: "/admin/seller-onboarding", label: "Seller onboarding settings", icon: Store },
        { href: "/admin/stores", label: "Store management", icon: Store },
        { href: "/admin/settlements", label: "Seller settlements", icon: Wallet },
        { href: "/admin/money-split", label: "Money split", icon: BadgePercent },
        { href: "/admin/commission", label: "Commission", icon: BadgePercent },
        { href: "/admin/membership", label: "Membership", icon: Crown },
        { href: "/admin/notifications", label: "Notifications", icon: Bell },
        { href: "/admin/incidents", label: "Incidents", icon: AlertTriangle },
        { href: "/admin/recovery-jobs", label: "Recovery jobs", icon: RotateCcw },
        { href: "/admin/sessions", label: "Active sessions", icon: MonitorSmartphone },
        { href: "/admin/security", label: "Two-step sign-in", icon: KeyRound },
      ],
    },
    { label: "Community", items: [{ href: "/admin/social", label: "Social moderation", icon: Sparkles }] },
    { label: "Content", items: [{ href: "/admin/cms", label: "Central CMS", icon: LayoutTemplate }, { href: "/admin/media", label: "Media management", icon: LayoutTemplate }] },
    {
      label: "Platform",
      items: [
        { href: "/admin/payments", label: "Payment settings", icon: CreditCard },
        { href: "/admin/payments-review", label: "Payment review", icon: ShieldAlert },
        { href: "/admin/delivery", label: "Delivery dashboard", icon: Truck },
        { href: "/admin/delivery/permissions", label: "Courier permissions", icon: ShieldCheck },
        { href: "/admin/delivery/approvals", label: "Seller account approvals", icon: PackageCheck },
        { href: "/admin/meta-ads", label: "Meta Ads Center", icon: Megaphone },
        { href: "/admin/analytics", label: "Performance & analytics", icon: Activity },
        { href: "/admin/platform", label: "Readiness & policies", icon: ShieldCheck },
        { href: "/admin/audit", label: "Server audit log", icon: ShieldCheck },
        { href: "/admin/assistant", label: "UI assistant", icon: Sparkles },
      ],
    },
  ],
  seller: [
    { label: "Workspace", items: [{ href: "/seller/dashboard", label: "Overview", icon: LayoutDashboard, exact: true }] },
    {
      label: "Orders",
      items: [
        { href: "/seller/orders", label: "Orders", icon: ShoppingBag, exact: true },
        { href: "/seller/returns", label: "Return requests", icon: RotateCcw, exact: true },
      ],
    },
    {
      label: "Catalogue",
      items: [
        { href: "/seller/products", label: "Products", icon: Package, exact: true },
        { href: "/seller/products/new", label: "Add a product", icon: Plus, exact: true },
        { href: "/seller/preorders", label: "Pre-orders", icon: CalendarClock },
      ],
    },
    { label: "Storefront", items: [{ href: "/seller/store", label: "Store profile", icon: Store, exact: true }] },
    {
      label: "Marketing",
      items: [{ href: "/seller/promotions", label: "Coupons", icon: BadgePercent, exact: true }, { href: "/seller/meta-ads", label: "Meta Ads Center", icon: Megaphone, exact: true }],
    },
    { label: "Communication", items: [{ href: "/seller/chat", label: "Messages", icon: MessageSquare }] },
    { label: "Money", items: [{ href: "/seller/finance", label: "Finance & payouts", icon: Wallet, exact: true }] },
    {
      label: "Delivery",
      items: [
        { href: "/seller/delivery", label: "ANAN Delivery (Admin)", icon: Truck, exact: true },
        { href: "/seller/delivery/my-couriers", label: "My Courier Partners", icon: PackageCheck, exact: true },
      ],
    },
    { label: "Account", items: [{ href: "/seller/security", label: "Security", icon: KeyRound, exact: true }] },
  ],
};

const apps: Record<
  WorkspaceApp,
  { name: string; suffix: string; eyebrow: string; home: string; login: string; mark: string }
> = {
  admin: {
    name: "ANAN",
    suffix: "Admin console",
    eyebrow: "Marketplace operations",
    home: "/admin",
    login: "/admin/login",
    mark: "bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)]",
  },
  seller: {
    name: "ANAN",
    suffix: "Seller Centre",
    eyebrow: "Your seller workspace",
    home: "/seller/dashboard",
    login: "/seller/login",
    mark: "bg-[linear-gradient(135deg,#2F8A5B_0%,#3FA0C9_100%)]",
  },
};

function isActive(item: NavItem, pathname: string) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

type SessionRole = { role: string; email: string | null; isSuperAdmin?: boolean };

export function WorkspaceShell({ app, children }: { app: WorkspaceApp; children: ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // The server decides the role. This only shows what the session already says,
  // so a wrong label can never grant access.
  const [session, setSession] = useState<SessionRole | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const config = apps[app];
  const admin = app === "admin";

  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  // My Courier Partners disappears entirely when Admin disables seller
  // own delivery integration (backend enforces it too).
  const [ownIntegrationEnabled, setOwnIntegrationEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (app !== "seller") return;
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/seller/delivery/own-integration", { cache: "no-store" });
        if (!alive || !res.ok) return;
        const payload = await res.json().catch(() => ({}));
        if (alive) setOwnIntegrationEnabled(Boolean(payload.ownIntegrationEnabled));
      } catch { /* keep nav as-is on a transient failure */ }
    })();
    return () => { alive = false; };
  }, [app, pathname]);

  useEffect(() => {
    let alive = true;
    // Only a definite 401/403 means "signed out". A 429 (rate limit, common
    // behind shared IPs) or a 5xx must not bounce a signed-in seller/admin to
    // the login page: retry briefly, then say the check failed.
    const check = async (attempt: number): Promise<void> => {
      try {
        const response = await fetch("/api/auth/otp/session", { cache: "no-store" });
        if (!alive) return;
        if (response.ok) {
          const payload = await response.json();
          if (!alive) return;
          if (payload?.user) {
            // A signed-in account with the wrong role (e.g. a CUSTOMER
            // opening /admin) must not see the workspace shell at all.
            // The server already refuses its data; send it to the
            // storefront instead of rendering the console around it.
            if (!canAccessWorkspace(app, payload.user.role)) {
              window.location.assign("/");
              return;
            }
            setSession({ role: payload.user.role, email: payload.user.email ?? null, isSuperAdmin: payload.user.isSuperAdmin });
            setAuthChecked(true);
            return;
          }
          window.location.assign(config.login);
          return;
        }
        if (response.status === 401 || response.status === 403) {
          window.location.assign(config.login);
          return;
        }
        throw new Error(`session check ${response.status}`);
      } catch {
        if (!alive) return;
        if (attempt < 2) {
          setTimeout(() => void check(attempt + 1), 1500);
          return;
        }
        setSessionCheckFailed(true);
        setAuthChecked(true);
      }
    };
    void check(0);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  async function signOut() {
    await fetch("/api/auth/otp/logout", { method: "POST" }).catch(() => undefined);
    window.location.assign(config.login);
  }

  const groups = navigation[app]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.href !== "/seller/delivery/my-couriers" || ownIntegrationEnabled !== false),
    }))
    .filter((group) => group.items.length > 0);

  if (!authChecked) {
    return (
      <div className={`min-h-screen grid place-items-center ${admin ? "bg-[#F5F5F6]" : "bg-[linear-gradient(160deg,#F6FCF8_0%,#FAFDFF_45%,#FBF9FF_100%)]"}`}>
        <p className="text-[12px] text-[#5F636E]">Checking your session…</p>
      </div>
    );
  }
  if (!session) {
    if (sessionCheckFailed) {
      return (
        <div className={`min-h-screen grid place-items-center ${admin ? "bg-[#F5F5F6]" : "bg-[linear-gradient(160deg,#F6FCF8_0%,#FAFDFF_45%,#FBF9FF_100%)]"}`}>
          <div className="text-center">
            <p className="text-[13px] font-semibold text-[#282C3F]">We could not check your session.</p>
            <p className="mt-1 text-[12px] text-[#5F636E]">You are not signed out — the check was rate-limited or the server hiccuped.</p>
            <button type="button" onClick={() => window.location.reload()} className="cta-outline mt-4">Try again</button>
          </div>
        </div>
      );
    }
    return null;
  }

  return (
    <div className={`min-h-screen ${admin ? "bg-[#F5F5F6]" : "bg-[linear-gradient(160deg,#F6FCF8_0%,#FAFDFF_45%,#FBF9FF_100%)] bg-fixed"}`}>
      <div className="lg:flex">
        <aside
          className={`sticky top-0 hidden h-screen w-[216px] shrink-0 flex-col lg:flex ${
            admin ? "bg-[#282C3F] text-white" : "border-r border-[#E1EFE6] bg-[linear-gradient(180deg,#F2FBF5_0%,#F1F9FF_55%,#F7F4FF_100%)]"
          }`}
        >
          <Link href={config.home} className="flex items-center gap-2 px-4 pb-3 pt-4" aria-label={`${config.name} ${config.suffix} home`}>
            <span className={`grid h-8 w-8 place-items-center rounded-[4px] text-[14px] font-black leading-none text-white ${config.mark}`}>A</span>
            <span className="min-w-0">
              <span className={`block text-[15px] font-extrabold uppercase leading-none tracking-[.02em] ${admin ? "text-white" : "text-[#282C3F]"}`}>
                {config.name}
              </span>
              <span className={`mt-1 block text-[9px] font-bold uppercase leading-none tracking-[.18em] ${admin ? "text-white/45" : "text-[#2F8A5B]"}`}>
                {config.suffix}
              </span>
            </span>
          </Link>

          <nav aria-label={`${config.suffix} sections`} className="flex-1 overflow-y-auto px-3 pb-4 soft-scrollbar">
            {groups.map((group) => (
              <div key={group.label} className="mb-3">
                <p className={`px-2.5 pb-1 text-[9px] font-bold uppercase tracking-[.16em] ${admin ? "text-white/35" : "text-[#5F636E]"}`}>
                  {group.label}
                </p>
                <ul className="grid gap-0.5">
                  {group.items.map((item) => {
                    const active = isActive(item, pathname);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={`flex min-h-[32px] items-center gap-2 rounded-[4px] px-2.5 py-1 text-[12px] font-semibold transition ${
                            admin
                              ? active
                                ? "bg-white/10 text-white shadow-[inset_3px_0_0_#FF3F6C]"
                                : "text-white/65 hover:bg-white/5 hover:text-white"
                              : active
                                ? "bg-white text-[#1F6B4A] shadow-[inset_3px_0_0_#2F8A5B]"
                                : "text-[#535766] hover:bg-white/70 hover:text-[#22303F]"
                          }`}
                        >
                          <item.icon size={14} aria-hidden className={active ? (admin ? "text-[#C21847]" : "text-[#2F8A5B]") : undefined} />
                          <span className="truncate">{item.label}</span>
                          {active ? <ChevronRight size={13} className={`ml-auto ${admin ? "text-[#C21847]" : "text-[#2F8A5B]"}`} aria-hidden /> : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

                      <div className={`m-2.5 rounded-[4px] p-3 ${admin ? "border border-white/10 bg-white/5" : "border border-[#D9EEE1] bg-white/80"}`}>
            <span className={`grid h-7 w-7 place-items-center rounded-[4px] ${admin ? "bg-white/10 text-[#FF8FA6]" : "bg-[#E8F8EE] text-[#2F8A5B]"}`}>
              <ShieldCheck size={14} aria-hidden />
            </span>
            <p className={`mt-2 text-[11px] font-bold ${admin ? "text-white" : "text-[#22303F]"}`}>
              {admin ? "Trust & safety" : "You run your store"}
            </p>
            <p className={`mt-1 text-[10.5px] leading-[1.15rem] ${admin ? "text-white/55" : "text-[#5C6875]"}`}>
              {admin
                ? "Every listing is reviewed before it reaches shoppers."
                : "You accept and cancel your own orders. Admin reviews each listing once before it goes live."}
            </p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header
            className={`sticky top-0 z-30 flex min-h-[48px] items-center justify-between gap-3 border-b px-3 backdrop-blur sm:px-5 lg:px-6 ${
              admin ? "border-[#EAEAEC] bg-white/95" : "border-[#EAEAEC] bg-white/95"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label={`Open ${config.suffix} menu`}
                aria-expanded={drawerOpen}
                className={`grid h-9 w-9 place-items-center rounded-[4px] border lg:hidden ${
                  admin ? "border-[#282C3F] bg-[#282C3F] text-white" : "border-[#EAEAEC] text-[#282C3F]"
                }`}
              >
                <Menu size={16} aria-hidden />
              </button>
              <div className="min-w-0">
                <p className="truncate text-[9px] font-bold uppercase tracking-[.18em] text-[#5F636E]">{config.eyebrow}</p>
                <p className="truncate text-[13px] font-bold text-[#282C3F]">{config.name} · {config.suffix}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {admin ? (
                <Link href="/admin/notifications" aria-label="Notifications" className="grid h-9 w-9 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#535766] transition hover:border-[#D4D5D9] hover:text-[#282C3F]">
                  <Bell size={15} aria-hidden />
                </Link>
              ) : null}
              <Link href="/" className="hidden h-9 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#282C3F] sm:inline-flex">
                <Store size={13} aria-hidden /> Storefront
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                className={`hidden h-9 items-center gap-1.5 rounded-lg px-3 text-[11px] font-bold uppercase tracking-[.06em] text-white transition sm:inline-flex ${admin ? "bg-[#282C3F] hover:bg-[#3A3F55]" : "bg-[#2F8A5B] hover:bg-[#277A50]"}`}
              >
                <LogOut size={13} aria-hidden /> Sign out
              </button>
              {session ? (
                <span className="hidden text-right sm:block" title={session.email ?? undefined}>
                  <span className="block text-[10px] font-bold uppercase tracking-[.08em] text-[#282C3F]">
                    {session.isSuperAdmin ? "SUPER ADMIN" : session.role}
                  </span>
                  <span className="block max-w-[180px] truncate text-[10px] text-[#5F636E]">{session.email ?? "Signed in"}</span>
                </span>
              ) : null}
              <span
                className={`grid h-9 w-9 place-items-center rounded-[4px] text-[11px] font-extrabold ${
                  admin ? "bg-[#D61C4E] hover:bg-[#C21847] text-white" : "bg-[#E8F8EE] text-[#1F7A46]"
                }`}
                aria-hidden
              >
                {admin ? "AD" : "SE"}
              </span>
            </div>
          </header>

          <main className="min-w-0 flex-1 px-3 py-4 sm:px-5 lg:px-6 lg:py-5">
            <div className="mx-auto w-full max-w-[1400px]">{children}</div>
          </main>

          <footer className={`border-t px-3 py-2 text-[10px] sm:px-5 lg:px-6 ${admin ? "border-[#EAEAEC] text-[#5F636E]" : "border-[#EAEAEC] text-[#5F636E]"}`}>
            <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-2">
              <span>{config.name} {config.suffix} · Bangladesh</span>
              <span>{admin ? "Only approved sellers and listings are shown to shoppers." : "Questions about review? Contact ANAN seller support."}</span>
            </div>
          </footer>
        </div>
      </div>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-[#282C3F]/60"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${config.suffix} menu`}
            className={`absolute inset-y-0 left-0 flex w-[86%] max-w-[320px] flex-col shadow-2xl ${admin ? "bg-[#282C3F] text-white" : "bg-[linear-gradient(180deg,#F2FBF5_0%,#F1F9FF_60%,#F7F4FF_100%)]"}`}
          >
            <div className={`flex items-center justify-between border-b px-4 py-4 ${admin ? "border-white/10" : "border-[#EAEAEC]"}`}>
              <Link href={config.home} className="flex items-center gap-2">
                <span className={`grid h-8 w-8 place-items-center rounded-[4px] text-xs font-black text-white ${config.mark}`}>A</span>
                <span className={`text-[11px] font-extrabold uppercase tracking-[.16em] ${admin ? "text-white" : "text-[#282C3F]"}`}>{config.suffix}</span>
              </Link>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu" className={`grid h-8 w-8 place-items-center rounded-[4px] ${admin ? "text-white/70" : "text-[#535766]"}`}>
                <X size={16} aria-hidden />
              </button>
            </div>
            <nav aria-label={`${config.suffix} sections`} className="flex-1 overflow-y-auto px-3 py-4">
              {groups.map((group) => (
                <div key={group.label} className="mb-4">
                  <p className={`px-2 pb-1.5 text-[9px] font-bold uppercase tracking-[.18em] ${admin ? "text-white/35" : "text-[#5F636E]"}`}>{group.label}</p>
                  <ul className="grid gap-0.5">
                    {group.items.map((item) => {
                      const active = isActive(item, pathname);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex min-h-[42px] items-center gap-2.5 rounded-[4px] px-3 text-[13px] font-semibold ${
                              admin
                                ? active ? "bg-white/10 text-white shadow-[inset_3px_0_0_#FF3F6C]" : "text-white/70"
                                : active ? "bg-white text-[#1F6B4A] shadow-[inset_3px_0_0_#2F8A5B]" : "text-[#535766]"
                            }`}
                          >
                            <item.icon size={16} aria-hidden className={active ? (admin ? "text-[#C21847]" : "text-[#2F8A5B]") : undefined} />
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
            <div className={`grid gap-2 border-t p-4 ${admin ? "border-white/10" : "border-[#EAEAEC]"}`}>
              <Link href="/" className={`flex min-h-[42px] items-center justify-center gap-2 rounded-[4px] border text-[11px] font-bold uppercase tracking-[.06em] ${admin ? "border-white/20 text-white" : "border-[#D4D5D9] text-[#282C3F]"}`}>
                <Store size={14} aria-hidden /> Storefront
              </Link>
              <button type="button" onClick={() => void signOut()} className="flex min-h-[42px] items-center justify-center gap-2 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] text-[11px] font-bold uppercase tracking-[.06em] text-white">
                <LogOut size={14} aria-hidden /> Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
