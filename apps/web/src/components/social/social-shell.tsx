"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Bookmark,
  Check,
  Clapperboard,
  Compass,
  Heart,
  Home,
  LayoutDashboard,
  MonitorSmartphone,
  Moon,
  Plus,
  PlusSquare,
  Search,
  ShoppingBag,
  Sun,
  UserRound,
} from "lucide-react";
import { useSocialTheme, type SocialTheme } from "@/components/social/social-theme";

const railNav = [
  { href: "/social", label: "Home", icon: Home },
  { href: "/social/explore", label: "Explore", icon: Compass },
  { href: "/social/reels", label: "Reels", icon: Clapperboard },
  { href: "/social/create", label: "Create", icon: PlusSquare },
  { href: "/social/search", label: "Search", icon: Search },
  { href: "/social/notifications", label: "Notifications", icon: Bell },
  { href: "/social/saved", label: "Saved", icon: Bookmark },
  { href: "/social/creator", label: "Creator Studio", icon: LayoutDashboard },
];

const phoneNav = [
  { href: "/social", label: "Home", icon: Home },
  { href: "/social/explore", label: "Explore", icon: Compass },
  { href: "/social/create", label: "Create", icon: Plus },
  { href: "/social/reels", label: "Reels", icon: Clapperboard },
  { href: "/social/me", label: "Profile", icon: UserRound },
];

const themeOptions: { value: SocialTheme; label: string; hint: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", hint: "Bright surfaces", icon: Sun },
  { value: "dark", label: "Dark", hint: "Night mode", icon: Moon },
  { value: "system", label: "System", hint: "Match this device", icon: MonitorSmartphone },
];

function ThemeMenu({ className = "" }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useSocialTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const Icon = resolvedTheme === "dark" ? Sun : Moon;

  return (
    <div ref={containerRef} className={`relative ${className}`.trim()}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`Appearance: ${theme === "system" ? `System (${resolvedTheme})` : theme}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="social-icon-button"
      >
        <Icon size={20} aria-hidden />
      </button>
      {open ? (
        <div role="menu" aria-label="Appearance" className="social-theme-menu">
          <p className="social-theme-menu-title">Appearance</p>
          {themeOptions.map((option) => {
            const OptionIcon = option.icon;
            const selected = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setTheme(option.value);
                  setOpen(false);
                }}
                className={`social-theme-option ${selected ? "is-selected" : ""}`}
              >
                <OptionIcon size={16} aria-hidden />
                <span className="min-w-0 flex-1 text-left">
                  <span className="block text-[12.5px] font-extrabold">{option.label}</span>
                  <span className="block text-[10.5px] opacity-70">{option.hint}</span>
                </span>
                {selected ? <Check size={15} aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function SocialShell({ children, flush = false }: { children: React.ReactNode; flush?: boolean }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/social" ? pathname === "/social" : pathname.startsWith(href));

  return (
    <div className="social-shell">
      {/* Phone top bar — tablet and desktop use the left rail instead. */}
      <header className="social-header">
        <div className="social-header-inner">
          <Link href="/social" className="flex shrink-0 items-center gap-2" aria-label="ANAN Social home">
            <span className="social-logo-mark">A</span>
            <span className="social-wordmark">
              ANAN
              <span className="social-wordmark-tag">social</span>
            </span>
          </Link>

          <div className="ml-auto flex items-center gap-1">
            <Link href="/social/create" aria-label="Create a post, reel or story" className="social-icon-button">
              <PlusSquare size={20} aria-hidden />
            </Link>
            <ThemeMenu />
            <Link href="/social/notifications" aria-label="Notifications" className="social-icon-button">
              <Bell size={20} aria-hidden />
            </Link>
            <Link href="/social/me" aria-label="Your profile" className="social-icon-button">
              <UserRound size={20} aria-hidden />
            </Link>
          </div>
        </div>
      </header>

      {/* Tablet rail (icons) and desktop sidebar (icons + labels). */}
      <aside className="social-rail" aria-label="Social">
        <Link href="/social" className="social-rail-logo" aria-label="ANAN Social home">
          <span className="social-logo-mark">A</span>
          <span className="social-rail-wordmark">
            ANAN
            <span className="social-wordmark-tag">social</span>
          </span>
        </Link>

        <nav aria-label="Social sections" className="social-rail-nav">
          {railNav.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={item.label}
                title={item.label}
                className={`social-rail-link ${item.href === "/social/create" ? "is-create" : ""} ${active ? "is-active" : ""}`}
              >
                <item.icon size={22} strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                <span className="social-rail-label">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="social-rail-footer">
          <Link href="/products" className="social-rail-link" title="Shop ANAN" aria-label="Shop ANAN">
            <ShoppingBag size={21} aria-hidden />
            <span className="social-rail-label">Shop</span>
          </Link>
          <ThemeMenu className="social-rail-theme" />
          <Link href="/account" className="social-rail-link" title="Account" aria-label="Your ANAN account">
            <UserRound size={21} aria-hidden />
            <span className="social-rail-label">Account</span>
          </Link>
        </div>
      </aside>

      <div className={`social-main ${flush ? "is-flush" : ""}`}>{children}</div>

      <nav aria-label="Social sections" className="social-bottom-nav">
        <div className="mx-auto flex max-w-md items-stretch justify-between px-1.5">
          {phoneNav.map((item) => {
            const active = isActive(item.href);
            if (item.href === "/social/create") {
              return (
                <Link key={item.href} href={item.href} aria-label="Create" className="social-bottom-link is-create">
                  <span className="social-bottom-create">
                    <item.icon size={22} strokeWidth={2.6} aria-hidden />
                  </span>
                  {item.label}
                </Link>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`social-bottom-link ${active ? "is-active" : ""}`}
              >
                <item.icon size={22} strokeWidth={active ? 2.5 : 1.8} aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export function SocialShopHint() {
  return (
    <p className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#94969F]">
      <Heart size={11} className="text-brand-600" aria-hidden /> Every post is shoppable — tap a tag to buy the look.
    </p>
  );
}
