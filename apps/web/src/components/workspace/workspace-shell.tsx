"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity, AlertTriangle, BadgePercent, Bell, Boxes, CalendarClock, ChevronDown, ChevronRight, CreditCard, Crown,
  FolderTree, Home, Keyboard, Languages, LayoutDashboard, LogOut, Menu, MonitorSmartphone, Moon, Pin,
  LayoutTemplate, MessageSquare, Package, PackageCheck, Plus, RotateCcw, Search, ShieldCheck, ShoppingBag, Sparkles,
  Star, Store, Sun, Ticket, Truck, Users, Wallet, X, ShieldAlert, Megaphone, KeyRound,
} from "lucide-react";
import { canAccessWorkspace } from "./workspace-access";
import { CommandPalette, ShortcutsHelp } from "@/components/panel/command-palette";

export type WorkspaceApp = "admin" | "seller";

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };
type NavGroup = { label: string; items: NavItem[] };

/** Bangla labels for shell chrome + navigation (BN/EN toggle). */
const BN: Record<string, string> = {
  Overview: "সারসংক্ষেপ", Marketplace: "মার্কেটপ্লেস", Operations: "অপারেশনস", Orders: "অর্ডার",
  Customers: "গ্রাহক", Inventory: "মজুদ", Products: "পণ্য", "Product review": "পণ্য যাচাই",
  "Returns & disputes": "রিটার্ন ও বিরোধ", "Return requests": "রিটার্ন অনুরোধ",
  Notifications: "নোটিফিকেশন", "Staff & permissions": "স্টাফ ও অনুমতি", "System health": "সিস্টেম হেলথ",
  "Seller applications": "বিক্রেতা আবেদন", "Store management": "স্টোর ব্যবস্থাপনা",
  "Seller settlements": "বিক্রেতা সেটেলমেন্ট", "Finance & payouts": "অর্থ ও পেআউট",
  Messages: "বার্তা", "Store profile": "স্টোর প্রোফাইল", Coupons: "কুপন", Security: "নিরাপত্তা",
  "ANAN Delivery (Admin)": "ANAN ডেলিভারি (অ্যাডমিন)", "My Courier Partners": "আমার কুরিয়ার পার্টনার",
  Workspace: "ওয়ার্কস্পেস", Catalogue: "ক্যাটালগ", "Add a product": "পণ্য যোগ করুন",
  "Pre-orders": "প্রি-অর্ডার", Storefront: "স্টোরফ্রন্ট", Marketing: "মার্কেটিং",
  Communication: "যোগাযোগ", Money: "টাকা", Delivery: "ডেলিভারি", Account: "অ্যাকাউন্ট",
  "Category management": "ক্যাটাগরি ব্যবস্থাপনা", "Chat moderation": "চ্যাট মডারেশন",
  "Review moderation": "রিভিউ মডারেশন", "Performance & analytics": "পারফরম্যান্স ও অ্যানালিটিক্স",
  "Server audit log": "সার্ভার অডিট লগ", Favourites: "প্রিয়", Recent: "সাম্প্রতিক",
  Search: "খুঁজুন", "Sign out": "সাইন আউট", Dashboard: "ড্যাশবোর্ড", "Payments & Finance": "পেমেন্ট ও অর্থ",
  "Marketing & Coupons": "মার্কেটিং ও কুপন", Content: "কনটেন্ট", Settings: "সেটিংস",
  Reconciliation: "হিসাব মেলানো", "Delivery confirmation": "ডেলিভারি নিশ্চিতকরণ",
  "My shop": "আমার দোকান", Staff: "কর্মচারী", "Pricing & promotions": "দাম ও প্রমোশন", Membership: "মেম্বারশিপ",
  Commission: "কমিশন", "Money split": "টাকার ভাগ", Incidents: "ঘটনা", "Recovery jobs": "রিকভারি কাজ",
};
const t = (lang: string, label: string) => (lang === "bn" ? BN[label] ?? label : label);

const navigation: Record<WorkspaceApp, NavGroup[]> = {
  admin: [
    { label: "Dashboard", items: [{ href: "/admin", label: "Operations", icon: LayoutDashboard, exact: true }, { href: "/admin/analytics", label: "Performance & analytics", icon: Activity }] },
    { label: "Orders", items: [
      { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
      { href: "/admin/returns", label: "Returns & disputes", icon: RotateCcw },
      { href: "/admin/delivery-confirmation", label: "Delivery confirmation", icon: PackageCheck },
      { href: "/admin/preorders", label: "Pre-order control", icon: CalendarClock },
    ] },
    { label: "Products", items: [
      { href: "/admin/products", label: "Product review", icon: PackageCheck },
      { href: "/admin/categories", label: "Category management", icon: FolderTree },
      { href: "/admin/inventory", label: "Inventory", icon: Boxes },
      { href: "/admin/digital", label: "Digital control center", icon: Ticket },
    ] },
    { label: "Delivery", items: [
      { href: "/admin/delivery", label: "Delivery dashboard", icon: Truck },
      { href: "/admin/delivery/permissions", label: "Courier permissions", icon: ShieldCheck },
      { href: "/admin/delivery/approvals", label: "Seller account approvals", icon: PackageCheck },
    ] },
    { label: "Payments & Finance", items: [
      { href: "/admin/payments", label: "Payment settings", icon: CreditCard },
      { href: "/admin/payments-review", label: "Payment review", icon: ShieldAlert },
      { href: "/admin/settlements", label: "Seller settlements", icon: Wallet },
      { href: "/admin/money-split", label: "Money split", icon: BadgePercent },
      { href: "/admin/commission", label: "Commission", icon: BadgePercent },
      { href: "/admin/reconciliation", label: "Reconciliation", icon: Activity },
    ] },
    { label: "Marketing & Coupons", items: [
      { href: "/admin/promotions", label: "Pricing & promotions", icon: BadgePercent },
      { href: "/admin/membership", label: "Membership", icon: Crown },
      { href: "/admin/meta-ads", label: "Meta Ads Center", icon: Megaphone },
      { href: "/admin/notifications", label: "Notifications", icon: Bell },
    ] },
    { label: "Customers", items: [
      { href: "/admin/customers", label: "Customers", icon: Users },
      { href: "/admin/stores", label: "Store management", icon: Store },
      { href: "/admin/seller-applications", label: "Seller applications", icon: Store },
      { href: "/admin/seller-onboarding", label: "Seller onboarding settings", icon: Store },
      { href: "/admin/chat", label: "Chat moderation", icon: MessageSquare },
      { href: "/admin/reviews", label: "Review moderation", icon: Star },
      { href: "/admin/social", label: "Social moderation", icon: Sparkles },
    ] },
    { label: "Content", items: [
      { href: "/admin/cms", label: "Central CMS", icon: LayoutTemplate },
      { href: "/admin/media", label: "Media management", icon: LayoutTemplate },
      { href: "/admin/tools", label: "AI tools", icon: Sparkles },
      { href: "/admin/assistant", label: "UI assistant", icon: Sparkles },
    ] },
    { label: "Settings", items: [
      { href: "/admin/platform", label: "Readiness & policies", icon: ShieldCheck },
      { href: "/admin/staff", label: "Staff & permissions", icon: ShieldCheck },
      { href: "/admin/security", label: "Two-step sign-in", icon: KeyRound },
      { href: "/admin/sessions", label: "Active sessions", icon: MonitorSmartphone },
      { href: "/admin/incidents", label: "Incidents", icon: AlertTriangle },
      { href: "/admin/recovery-jobs", label: "Recovery jobs", icon: RotateCcw },
      { href: "/admin/audit", label: "Server audit log", icon: ShieldCheck },
      { href: "/admin/health", label: "System health", icon: Activity },
    ] },
  ],
  seller: [
    { label: "Dashboard", items: [{ href: "/seller/dashboard", label: "Overview", icon: LayoutDashboard, exact: true }] },
    { label: "Orders", items: [
      { href: "/seller/orders", label: "Orders", icon: ShoppingBag, exact: true },
      { href: "/seller/returns", label: "Return requests", icon: RotateCcw, exact: true },
    ] },
    { label: "Products", items: [
      { href: "/seller/products", label: "Products", icon: Package, exact: true },
      { href: "/seller/products/new", label: "Add a product", icon: Plus, exact: true },
      { href: "/seller/preorders", label: "Pre-orders", icon: CalendarClock },
    ] },
    { label: "Delivery", items: [
      { href: "/seller/delivery", label: "ANAN Delivery (Admin)", icon: Truck, exact: true },
      { href: "/seller/delivery/my-couriers", label: "My Courier Partners", icon: PackageCheck, exact: true },
    ] },
    { label: "Payments & Finance", items: [{ href: "/seller/finance", label: "Finance & payouts", icon: Wallet, exact: true }] },
    { label: "Marketing & Coupons", items: [
      { href: "/seller/promotions", label: "Coupons", icon: BadgePercent, exact: true },
      { href: "/seller/meta-ads", label: "Meta Ads Center", icon: Megaphone, exact: true },
    ] },
    { label: "Customers", items: [{ href: "/seller/chat", label: "Messages", icon: MessageSquare }] },
    { label: "Content", items: [{ href: "/seller/store", label: "My shop", icon: Store, exact: true }, { href: "/seller/store/staff", label: "Staff", icon: Users, exact: true }] },
    { label: "Settings", items: [{ href: "/seller/security", label: "Security", icon: KeyRound, exact: true }] },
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
type Notice = { id: string; title: string; message: string; readAt: string | null; createdAt: string };

function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; }
  catch { return fallback; }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export function WorkspaceShell({ app, children }: { app: WorkspaceApp; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [session, setSession] = useState<SessionRole | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const [ownIntegrationEnabled, setOwnIntegrationEnabled] = useState<boolean | null>(null);
  const [badges, setBadges] = useState<Record<string, number>>({});
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [dark, setDark] = useState(false);
  const [lang, setLang] = useState<"en" | "bn">("en");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [staffLabel, setStaffLabel] = useState("");
  const config = apps[app];
  const admin = app === "admin";
  const scope = admin ? "admin" : "seller";

  useEffect(() => {
    setCollapsed(load(`anan-panel-collapsed-${app}`, []));
    setFavourites(load(`anan-panel-favourites-${app}`, []));
    setRecent(load(`anan-panel-recent-${app}`, []));
    setDark(load("anan-panel-dark", false));
    setLang(load("anan-panel-lang", "en"));
  }, [app]);

  const groups = useMemo(() => navigation[app]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.href !== "/seller/delivery/my-couriers" || ownIntegrationEnabled !== false),
    }))
    .filter((group) => group.items.length > 0), [app, ownIntegrationEnabled]);
  const allItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const current = allItems.filter((item) => isActive(item, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const currentGroup = groups.find((g) => g.items.some((i) => i.href === current?.href));

  useEffect(() => {
    if (!current) return;
    setRecent((prev) => {
      const next = [current.href, ...prev.filter((h) => h !== current.href)].slice(0, 5);
      save(`anan-panel-recent-${app}`, next);
      return next;
    });
  }, [pathname]);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    void fetch(`/api/panel/${scope}/badges`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.badges) setBadges(d.badges); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [session, scope, pathname]);

  useEffect(() => {
    let pendingG = false;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setPaletteOpen((v) => !v); return;
      }
      if (typing) return;
      if (event.key === "?") { setShortcutsOpen(true); return; }
      if (pendingG) {
        pendingG = false;
        if (event.key === "d") router.push(config.home);
        if (event.key === "o") router.push(admin ? "/admin/orders" : "/seller/orders");
        if (event.key === "p") router.push(admin ? "/admin/products" : "/seller/products");
        return;
      }
      if (event.key === "g") { pendingG = true; setTimeout(() => { pendingG = false; }, 900); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [admin, config.home, router]);

  useEffect(() => {
    if (app !== "seller") return;
    const beat = () => { void fetch("/api/seller/shop/heartbeat", { method: "POST" }).catch(() => undefined); };
    beat();
    const timer = setInterval(beat, 120_000);
    return () => clearInterval(timer);
  }, [app]);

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
    const check = async (attempt: number): Promise<void> => {
      try {
        const response = await fetch("/api/auth/otp/session", { cache: "no-store" });
        if (!alive) return;
        if (response.ok) {
          const payload = await response.json();
          if (!alive) return;
          if (payload?.user) {
            if (!canAccessWorkspace(app, payload.user.role)) {
              // Shop staff (own CUSTOMER account) may enter the seller shell
              // for their shop only — never /admin. Server guards data.
              if (app === "seller" && payload.user.role === "CUSTOMER") {
                const shopsRes = await fetch("/api/seller/shop/my-shops", { cache: "no-store" }).catch(() => null);
                const shops = shopsRes?.ok ? await shopsRes.json().catch(() => ({})) : {};
                if (Array.isArray(shops.staffShops) && shops.staffShops.length) {
                  const shop = shops.staffShops[0];
                  const roleBn: Record<string, string> = { MANAGER: "ম্যানেজার", ORDER: "অর্ডার কর্মী", PRODUCT: "পণ্য কর্মী", CHAT: "চ্যাট কর্মী", FINANCE: "হিসাব কর্মী", CUSTOM: "কাস্টম" };
                  setStaffLabel(`${shop.storeName} · কর্মচারী: ${payload.user.name ?? payload.user.email ?? ""} (${roleBn[shop.rolePreset] ?? shop.rolePreset})`);
                  setSession({ role: payload.user.role, email: payload.user.email ?? null, isSuperAdmin: false });
                  setAuthChecked(true);
                  return;
                }
              }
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
    return () => { alive = false; };
  }, []);

  useEffect(() => { setDrawerOpen(false); setNoticesOpen(false); }, [pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setDrawerOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  async function signOut() {
    await fetch("/api/auth/otp/logout", { method: "POST" }).catch(() => undefined);
    window.location.assign(config.login);
  }

  async function openNotices() {
    setNoticesOpen((v) => !v);
    try {
      const url = admin ? "/api/admin/notifications" : "/api/panel/seller/notifications";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const items = (data.notifications ?? data.items ?? []) as Notice[];
      setNotices(items.slice(0, 8));
      setUnread(data.unreadCount ?? data.unread ?? items.filter((i) => !i.readAt).length);
    } catch { /* dropdown stays empty */ }
  }
  async function markAllNotices() {
    await fetch(`/api/panel/${scope}/notifications/mark-all`, { method: "POST" }).catch(() => undefined);
    setNotices((prev) => prev.map((n) => ({ ...n, readAt: new Date().toISOString() })));
    setUnread(0);
    setBadges((prev) => ({ ...prev, "/admin/notifications": 0, notifications: 0 }));
  }

  function toggleFavourite(href: string) {
    setFavourites((prev) => {
      const next = prev.includes(href) ? prev.filter((h) => h !== href) : [...prev, href].slice(0, 8);
      save(`anan-panel-favourites-${app}`, next);
      return next;
    });
  }
  function toggleGroup(label: string) {
    setCollapsed((prev) => {
      const next = prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label];
      save(`anan-panel-collapsed-${app}`, next);
      return next;
    });
  }

  const badgeFor = (href: string) => badges[href] ?? 0;
  const noticeBadge = admin ? badgeFor("/admin/notifications") : (badges.notifications ?? 0);

  const navLink = (item: NavItem, mobile = false) => {
    const active = isActive(item, pathname);
    const badge = badgeFor(item.href);
    const pinned = favourites.includes(item.href);
    return (
      <span key={item.href} className="group relative flex items-center">
        <Link href={item.href} aria-current={active ? "page" : undefined}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-[4px] px-2.5 font-semibold transition ${
            mobile ? "min-h-[42px] text-[13px]" : "min-h-[32px] py-1 text-[12px]"
          } ${admin
            ? active ? "bg-white/10 text-white shadow-[inset_3px_0_0_#FF3F6C]" : "text-white/65 hover:bg-white/5 hover:text-white"
            : active ? "bg-white text-[#1F6B4A] shadow-[inset_3px_0_0_#2F8A5B]" : "text-[#535766] hover:bg-white/70 hover:text-[#22303F]"}`}>
          <item.icon size={mobile ? 16 : 14} aria-hidden className={active ? (admin ? "text-[#FF8FA6]" : "text-[#2F8A5B]") : undefined} />
          <span className="truncate">{t(lang, item.label)}</span>
          {badge > 0 ? (
            <span className="ml-auto shrink-0 rounded-full bg-[#D61C4E] px-1.5 py-px text-[10px] font-extrabold text-white"
              aria-label={`${badge} waiting`}>{badge > 99 ? "99+" : badge}</span>
          ) : active ? <ChevronRight size={13} className={`ml-auto ${admin ? "text-[#FF8FA6]" : "text-[#2F8A5B]"}`} aria-hidden /> : null}
        </Link>
        <button type="button" onClick={() => toggleFavourite(item.href)}
          aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label} to favourites`} aria-pressed={pinned}
          className={`absolute right-1 grid h-6 w-6 place-items-center rounded ${pinned ? "text-[#FFB020]" : "opacity-0 group-hover:opacity-70 focus:opacity-100"} ${admin ? "text-white/70" : "text-[#535766]"}`}>
          <Pin size={11} aria-hidden fill={pinned ? "currentColor" : "none"} />
        </button>
      </span>
    );
  };

  const sidebarNav = (mobile = false) => (
    <nav aria-label={`${config.suffix} sections`} className={`flex-1 overflow-y-auto px-3 ${mobile ? "py-4" : "pb-4 soft-scrollbar"}`}>
      {favourites.length ? (
        <div className="mb-3">
          <p className={`px-2.5 pb-1 text-[9px] font-bold uppercase tracking-[.16em] ${admin ? "text-white/35" : "text-[#5F636E]"}`}>{t(lang, "Favourites")}</p>
          <div className="grid gap-0.5">{allItems.filter((i) => favourites.includes(i.href)).map((i) => navLink(i, mobile))}</div>
        </div>
      ) : null}
      {groups.map((group) => {
        const isCollapsed = collapsed.includes(group.label) && !group.items.some((i) => isActive(i, pathname));
        return (
          <div key={group.label} className="mb-3">
            <button type="button" onClick={() => toggleGroup(group.label)} aria-expanded={!isCollapsed}
              className={`flex w-full items-center justify-between px-2.5 pb-1 text-[9px] font-bold uppercase tracking-[.16em] ${admin ? "text-white/35" : "text-[#5F636E]"}`}>
              {t(lang, group.label)}
              <ChevronDown size={11} aria-hidden className={isCollapsed ? "-rotate-90 transition" : "transition"} />
            </button>
            {!isCollapsed ? <div className="grid gap-0.5">{group.items.map((item) => navLink(item, mobile))}</div> : null}
          </div>
        );
      })}
      {recent.length > 1 ? (
        <div className="mb-3">
          <p className={`px-2.5 pb-1 text-[9px] font-bold uppercase tracking-[.16em] ${admin ? "text-white/35" : "text-[#5F636E]"}`}>{t(lang, "Recent")}</p>
          <div className="grid gap-0.5">
            {allItems.filter((i) => recent.includes(i.href) && i.href !== current?.href).slice(0, 4).map((i) => navLink(i, mobile))}
          </div>
        </div>
      ) : null}
    </nav>
  );

  if (!authChecked) {
    return (
      <div className={`min-h-screen grid place-items-center ${admin ? "bg-[#F5F5F6]" : "bg-[#F6FCF8]"}`}>
        <p className="text-[12px] text-[#5F636E]">Checking your session…</p>
      </div>
    );
  }
  if (!session) {
    if (sessionCheckFailed) {
      return (
        <div className={`min-h-screen grid place-items-center ${admin ? "bg-[#F5F5F6]" : "bg-[#F6FCF8]"}`}>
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

  const mobileTabs = admin
    ? [{ href: "/admin", label: "Home", icon: Home }, { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
       { href: "/admin/products", label: "Review", icon: PackageCheck }, { href: "/admin/customers", label: "Customers", icon: Users }]
    : [{ href: "/seller/dashboard", label: "Home", icon: Home }, { href: "/seller/orders", label: "Orders", icon: ShoppingBag },
       { href: "/seller/products", label: "Products", icon: Package }, { href: "/seller/chat", label: "Messages", icon: MessageSquare }];

  return (
    <div className={`min-h-screen ${dark ? "panel-dark" : ""} ${admin ? "bg-[#F5F5F6]" : "bg-[#F7FBF8]"}`}>
      <div className="lg:flex">
        <aside className={`sticky top-0 hidden h-screen w-[228px] shrink-0 flex-col lg:flex ${
          admin ? "bg-[#282C3F] text-white" : "border-r border-[#E1EFE6] bg-[#F2FBF5]"}`}>
          <Link href={config.home} className="flex items-center gap-2 px-4 pb-3 pt-4" aria-label={`${config.name} ${config.suffix} home`}>
            <span className={`grid h-8 w-8 place-items-center rounded-[4px] text-[14px] font-black leading-none text-white ${config.mark}`}>A</span>
            <span className="min-w-0">
              <span className={`block text-[15px] font-extrabold uppercase leading-none tracking-[.02em] ${admin ? "text-white" : "text-[#282C3F]"}`}>{config.name}</span>
              <span className={`mt-1 block text-[9px] font-bold uppercase leading-none tracking-[.18em] ${admin ? "text-white/45" : "text-[#2F8A5B]"}`}>{config.suffix}</span>
            </span>
          </Link>
          {sidebarNav()}
          <div className={`m-2.5 rounded-[4px] p-3 ${admin ? "border border-white/10 bg-white/5" : "border border-[#D9EEE1] bg-white"}`}>
            <span className={`grid h-7 w-7 place-items-center rounded-[4px] ${admin ? "bg-white/10 text-[#FF8FA6]" : "bg-[#E8F8EE] text-[#2F8A5B]"}`}>
              <ShieldCheck size={14} aria-hidden />
            </span>
            <p className={`mt-2 text-[11px] font-bold ${admin ? "text-white" : "text-[#22303F]"}`}>{admin ? "Trust & safety" : "You run your store"}</p>
            <p className={`mt-1 text-[10.5px] leading-[1.15rem] ${admin ? "text-white/55" : "text-[#5C6875]"}`}>
              {admin ? "Every listing is reviewed before it reaches shoppers."
                : "You accept and cancel your own orders. Admin reviews each listing once before it goes live."}
            </p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex min-h-[48px] items-center justify-between gap-2 border-b border-[#EAEAEC] bg-white px-3 sm:px-5 lg:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <button type="button" onClick={() => setDrawerOpen(true)} aria-label={`Open ${config.suffix} menu`}
                aria-expanded={drawerOpen}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-[4px] border lg:hidden ${
                  admin ? "border-[#282C3F] bg-[#282C3F] text-white" : "border-[#EAEAEC] text-[#282C3F]"}`}>
                <Menu size={16} aria-hidden />
              </button>
              <nav aria-label="Breadcrumb" className="min-w-0">
                <ol className="flex items-center gap-1 text-[11px] text-[#5F636E]">
                  <li className="hidden md:block"><Link href={config.home} className="font-bold hover:text-[#C21847]">{config.suffix}</Link></li>
                  {currentGroup ? <li className="hidden items-center gap-1 md:flex"><ChevronRight size={11} aria-hidden /><span className="hidden sm:inline">{t(lang, currentGroup.label)}</span></li> : null}
                  {current ? <li className="flex items-center gap-1"><ChevronRight size={11} aria-hidden className="hidden md:block" /><span aria-current="page" className="truncate font-extrabold text-[#282C3F]">{t(lang, current.label)}</span></li> : null}
                </ol>
              </nav>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={() => setPaletteOpen(true)}
                className="flex h-9 items-center gap-2 rounded-[4px] border border-[#EAEAEC] px-2.5 text-[11px] font-semibold text-[#5F636E] hover:border-[#D4D5D9]"
                aria-label="Global search (Ctrl K)">
                <Search size={14} aria-hidden />
                <span className="hidden md:inline">{t(lang, "Search")}…</span>
                <kbd className="hidden rounded border border-[#EAEAEC] px-1 text-[9px] font-bold md:inline">Ctrl K</kbd>
              </button>
              <span className="relative">
                <button type="button" onClick={() => void openNotices()} aria-label="Notification centre" aria-expanded={noticesOpen}
                  className="relative grid h-9 w-9 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#535766] hover:text-[#282C3F]">
                  <Bell size={15} aria-hidden />
                  {noticeBadge > 0 ? <span className="absolute -right-1 -top-1 rounded-full bg-[#D61C4E] px-1 text-[9px] font-extrabold text-white">{noticeBadge > 99 ? "99+" : noticeBadge}</span> : null}
                </button>
                {noticesOpen ? (
                  <span className="absolute right-0 z-40 mt-1 block w-[320px] max-w-[86vw] rounded-[6px] border border-[#EAEAEC] bg-white shadow-xl panel-surface">
                    <span className="flex items-center justify-between border-b border-[#EAEAEC] px-3 py-2">
                      <span className="text-[12px] font-extrabold text-[#282C3F]">Notifications{unread ? ` · ${unread} unread` : ""}</span>
                      <button type="button" className="text-[11px] font-bold text-[#C21847]" onClick={() => void markAllNotices()}>Mark all read</button>
                    </span>
                    {notices.length ? notices.map((n) => (
                      <span key={n.id} className={`block border-b border-[#F1F1F3] px-3 py-2 ${n.readAt ? "opacity-60" : ""}`}>
                        <span className="block text-[12px] font-bold text-[#282C3F]">{n.title}</span>
                        <span className="block truncate text-[11px] text-[#535766]">{n.message}</span>
                        <span className="block text-[10px] text-[#5F636E]">{new Date(n.createdAt).toLocaleString("en-BD")}</span>
                      </span>
                    )) : <span className="block px-3 py-6 text-center text-[12px] text-[#535766]">No notifications yet.</span>}
                    {admin ? <Link href="/admin/notifications" className="block px-3 py-2 text-center text-[11px] font-bold text-[#C21847]">Open notification centre</Link> : null}
                  </span>
                ) : null}
              </span>
              <button type="button" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
                onClick={() => { setDark((v) => { save("anan-panel-dark", !v); return !v; }); }}
                className="grid h-9 w-9 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#535766] hover:text-[#282C3F]">
                {dark ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
              </button>
              <button type="button" aria-label="Toggle Bangla / English labels"
                onClick={() => { const next = lang === "en" ? "bn" : "en"; setLang(next); save("anan-panel-lang", next); }}
                className="flex h-9 items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2 text-[11px] font-extrabold text-[#535766] hover:text-[#282C3F]">
                <Languages size={14} aria-hidden /> {lang === "en" ? "বাংলা" : "EN"}
              </button>
              <button type="button" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}
                className="hidden h-9 w-9 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#535766] hover:text-[#282C3F] sm:grid">
                <Keyboard size={15} aria-hidden />
              </button>
              <Link href="/" className="hidden h-9 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-3 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] hover:border-[#282C3F] sm:inline-flex">
                <Store size={13} aria-hidden /> Storefront
              </Link>
              <button type="button" onClick={() => void signOut()}
                className={`hidden h-9 items-center gap-1.5 rounded-[4px] px-3 text-[11px] font-bold uppercase tracking-[.06em] text-white sm:inline-flex ${admin ? "bg-[#282C3F] hover:bg-[#3A3F55]" : "bg-[#2F8A5B] hover:bg-[#277A50]"}`}>
                <LogOut size={13} aria-hidden /> {t(lang, "Sign out")}
              </button>
              <span className="hidden text-right xl:block" title={session.email ?? undefined}>
                <span className="block text-[10px] font-bold uppercase tracking-[.08em] text-[#282C3F]">
                  {staffLabel || (session.isSuperAdmin ? "SUPER ADMIN" : session.role)}
                </span>
                <span className="block max-w-[160px] truncate text-[10px] text-[#5F636E]">{session.email ?? "Signed in"}</span>
              </span>
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[4px] text-[11px] font-extrabold ${admin ? "bg-[#D61C4E] text-white" : "bg-[#E8F8EE] text-[#1F7A46]"}`} aria-hidden>
                {admin ? "AD" : "SE"}
              </span>
            </div>
          </header>

          <main className="min-w-0 flex-1 px-3 pb-20 pt-4 sm:px-5 lg:px-6 lg:pb-5 lg:pt-5">
            <div className="mx-auto w-full max-w-[1400px]">{children}</div>
          </main>

          <footer className="hidden border-t border-[#EAEAEC] px-3 py-2 text-[10px] text-[#5F636E] sm:px-5 lg:block lg:px-6">
            <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-2">
              <span>{config.name} {config.suffix} · Bangladesh</span>
              <span>{admin ? "Only approved sellers and listings are shown to shoppers." : "Questions about review? Contact ANAN seller support."}</span>
            </div>
          </footer>
        </div>
      </div>

      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#EAEAEC] bg-white pb-[env(safe-area-inset-bottom)] panel-surface lg:hidden">
        {mobileTabs.map((tab) => {
          const active = pathname === tab.href || (tab.href !== "/admin" && tab.href !== "/seller/dashboard" && pathname.startsWith(tab.href));
          const badge = badgeFor(tab.href);
          return (
            <Link key={tab.href} href={tab.href} aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${active ? "text-[#C21847]" : "text-[#535766]"}`}>
              <tab.icon size={18} aria-hidden />
              {tab.label}
              {badge > 0 ? <span className="absolute right-[18%] top-1 rounded-full bg-[#D61C4E] px-1 text-[9px] font-extrabold text-white">{badge > 99 ? "99+" : badge}</span> : null}
            </Link>
          );
        })}
        <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open full menu"
          className="flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#535766]">
          <Menu size={18} aria-hidden /> Menu
        </button>
      </nav>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close menu" onClick={() => setDrawerOpen(false)} className="absolute inset-0 bg-[#282C3F]/60" />
          <div role="dialog" aria-modal="true" aria-label={`${config.suffix} menu`}
            className={`absolute inset-y-0 left-0 flex w-[86%] max-w-[320px] flex-col shadow-2xl ${admin ? "bg-[#282C3F] text-white" : "bg-[#F2FBF5]"}`}>
            <div className={`flex items-center justify-between border-b px-4 py-4 ${admin ? "border-white/10" : "border-[#EAEAEC]"}`}>
              <Link href={config.home} className="flex items-center gap-2">
                <span className={`grid h-8 w-8 place-items-center rounded-[4px] text-xs font-black text-white ${config.mark}`}>A</span>
                <span className={`text-[11px] font-extrabold uppercase tracking-[.16em] ${admin ? "text-white" : "text-[#282C3F]"}`}>{config.suffix}</span>
              </Link>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu" className={`grid h-8 w-8 place-items-center rounded-[4px] ${admin ? "text-white/70" : "text-[#535766]"}`}>
                <X size={16} aria-hidden />
              </button>
            </div>
            {sidebarNav(true)}
            <div className={`grid gap-2 border-t p-4 ${admin ? "border-white/10" : "border-[#EAEAEC]"}`}>
              <Link href="/" className={`flex min-h-[42px] items-center justify-center gap-2 rounded-[4px] border text-[11px] font-bold uppercase tracking-[.06em] ${admin ? "border-white/20 text-white" : "border-[#D4D5D9] text-[#282C3F]"}`}>
                <Store size={14} aria-hidden /> Storefront
              </Link>
              <button type="button" onClick={() => void signOut()} className="flex min-h-[42px] items-center justify-center gap-2 rounded-[4px] bg-[#D61C4E] text-[11px] font-bold uppercase tracking-[.06em] text-white">
                <LogOut size={14} aria-hidden /> {t(lang, "Sign out")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <CommandPalette scope={scope} open={paletteOpen} onClose={() => setPaletteOpen(false)}
        pages={allItems.map((i) => ({ title: i.label, href: i.href, kind: "page" }))} />
      <ShortcutsHelp open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
