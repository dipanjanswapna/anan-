"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Clapperboard, Compass, Heart, Home, Moon, PlusSquare, Search, ShoppingBag, Sun, UserRound } from "lucide-react";
import { useSocialTheme } from "@/components/social/social-theme";

const topNav = [
  { href: "/social", label: "Home", icon: Home },
  { href: "/social/explore", label: "Explore", icon: Compass },
  { href: "/social/reels", label: "Reels", icon: Clapperboard },
  { href: "/social/search", label: "Search", icon: Search },
  { href: "/social/notifications", label: "Notifications", icon: Bell },
  { href: "/social/saved", label: "Saved", icon: Heart },
];

const bottomNav = [
  { href: "/social", label: "Home", icon: Home },
  { href: "/social/explore", label: "Explore", icon: Compass },
  { href: "/social/reels", label: "Reels", icon: Clapperboard },
  { href: "/social/saved", label: "Saved", icon: Heart },
  { href: "/social/creator", label: "Studio", icon: PlusSquare },
];

export function SocialShell({ children, flush = false }: { children: React.ReactNode; flush?: boolean }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/social" ? pathname === "/social" : pathname.startsWith(href));

  return (
    <div className="min-h-[100dvh] bg-white">
      <header className="sticky top-0 z-40 border-b border-[#F5F5F6] bg-white/95 backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-[1100px] items-center gap-3 px-3 sm:h-16 sm:px-5">
          <Link href="/social" className="flex shrink-0 items-center gap-2" aria-label="ANAN Social home">
            <span className="grid h-8 w-8 place-items-center rounded-[6px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-[15px] font-black leading-none text-white">
              A
            </span>
            <span className="text-[18px] font-extrabold uppercase leading-none tracking-[-.4px] text-[#282C3F] sm:text-[20px]">
              ANAN
              <span className="ml-1.5 hidden text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C] sm:inline">social</span>
            </span>
          </Link>

          <nav aria-label="Social" className="mx-auto hidden items-center gap-1 md:flex">
            {topNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive(item.href) ? "page" : undefined}
                className={`grid h-10 w-10 place-items-center rounded-[4px] transition ${
                  isActive(item.href) ? "bg-[#F5F5F6] text-[#FF3F6C]" : "text-[#535766] hover:bg-[#F5F5F6] hover:text-[#FF3F6C]"
                }`}
                aria-label={item.label}
              >
                <item.icon size={21} strokeWidth={isActive(item.href) ? 2.4 : 1.9} />
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <Link
              href="/products"
              className="hidden items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-3 py-2 text-[11px] font-bold uppercase tracking-[.04em] text-[#FF3F6C] transition hover:bg-[#FFE1E9] sm:inline-flex"
            >
              <ShoppingBag size={15} aria-hidden /> Shop
            </Link>
            <button
              type="button"
              onClick={() => { const t = useSocialTheme(); const next = t.theme === "dark" ? "light" : t.theme === "light" ? "system" : "dark"; t.setTheme(next); }}
              aria-label="Switch theme"
              className="grid h-10 w-10 place-items-center rounded-[4px] text-[#535766] transition hover:bg-[#F5F5F6] hover:text-[#FF3F6C]"
            >
              {useSocialTheme().resolvedTheme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <Link href="/social/search" aria-label="Search Social" className="grid h-10 w-10 place-items-center rounded-[4px] text-[#535766] transition hover:bg-[#F5F5F6] hover:text-[#FF3F6C] md:hidden">
              <Search size={20} />
            </Link>
            <Link href="/social/notifications" aria-label="Notifications" className="grid h-10 w-10 place-items-center rounded-[4px] text-[#535766] transition hover:bg-[#F5F5F6] hover:text-[#FF3F6C] md:hidden">
              <Bell size={20} />
            </Link>
            <Link href="/social/creator" aria-label="Creator studio" className="grid h-10 w-10 place-items-center rounded-[4px] text-[#535766] transition hover:bg-[#F5F5F6] hover:text-[#FF3F6C]">
              <PlusSquare size={20} />
            </Link>
            <Link href="/account" aria-label="Your ANAN account" className="grid h-10 w-10 place-items-center rounded-[4px] text-[#535766] transition hover:bg-[#F5F5F6] hover:text-[#FF3F6C]">
              <UserRound size={20} />
            </Link>
          </div>
        </div>
      </header>

      <div className={flush ? "" : "pb-[68px] md:pb-0"}>{children}</div>

      <nav
        aria-label="Social sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#F5F5F6] bg-white/97 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <div className="mx-auto flex max-w-md items-stretch justify-between px-2">
          {bottomNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[9.5px] font-bold uppercase tracking-[.04em] transition ${
                isActive(item.href) ? "text-[#FF3F6C]" : "text-[#94969F]"
              }`}
            >
              <item.icon size={22} strokeWidth={isActive(item.href) ? 2.5 : 1.8} aria-hidden />
              {item.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
