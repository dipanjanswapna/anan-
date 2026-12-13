"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  HelpCircle,
  Menu,
  MessageCircle,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Ticket,
  UserRound,
  X,
} from "lucide-react";
import { CART_UPDATED_EVENT } from "@/lib/product-actions";
import { CHAT_UNREAD_EVENT } from "@/lib/chat-events";
import { buildCategoryTree, type CatalogCategory, type CategoryNode } from "@/lib/category-tree";

/** Shown only when the catalogue API cannot be reached, so the shop stays navigable. */
const fallbackTree: CategoryNode[] = [
  "Fashion",
  "Electronics",
  "Beauty",
  "Home & Living",
  "Grocery",
  "Books",
].map((nameEn, index) => ({
  id: `fallback-${index}`,
  nameEn,
  nameBn: null,
  slug: ["fashion", "electronics", "beauty", "home-kitchen", "grocery", "books"][index] ?? "fashion",
  parentId: null,
  sortOrder: index,
  level: 1,
  productCount: 0,
  ownProductCount: 0,
  children: [],
}));

function MegaPanel({ node }: { node: CategoryNode }) {
  const columns = node.children.slice(0, 5);
  return (
    <div className="absolute left-1/2 top-full z-40 w-[min(1100px,calc(100vw-32px))] -translate-x-1/2 pt-2">
      <div className="overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)]">
        {columns.length ? (
          <div
            className="grid"
            style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
          >
            {columns.map((column) => (
              <div key={column.id} className="border-r border-[#EAEAEC] p-4 last:border-r-0 odd:bg-white even:bg-[#FBFBFB]">
                <Link
                  href={`/categories/${encodeURIComponent(column.slug)}`}
                  className="block text-[12px] font-bold uppercase tracking-[.04em] text-[#C21847] hover:underline"
                >
                  {column.nameEn}
                </Link>
                <ul className="mt-2.5 space-y-1.5">
                  {column.children.length ? (
                    column.children.map((leaf) => (
                      <li key={leaf.id}>
                        <Link
                          href={`/categories/${encodeURIComponent(leaf.slug)}`}
                          className="text-[13px] text-[#282C3F] hover:font-bold"
                        >
                          {leaf.nameEn}
                        </Link>
                      </li>
                    ))
                  ) : (
                    <li>
                      <Link
                        href={`/categories/${encodeURIComponent(column.slug)}`}
                        className="text-[13px] text-[#282C3F] hover:font-bold"
                      >
                        Shop all {column.nameEn}
                      </Link>
                    </li>
                  )}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4">
            <Link href={`/categories/${encodeURIComponent(node.slug)}`} className="text-[13px] font-bold text-[#282C3F] hover:text-[#C21847]">
              Shop all {node.nameEn}
            </Link>
          </div>
        )}
        <Link
          href={`/categories/${encodeURIComponent(node.slug)}`}
          className="flex items-center justify-between border-t border-[#EAEAEC] bg-white px-4 py-2.5 text-[11px] font-bold uppercase tracking-[.08em] text-[#C21847] hover:bg-[#FFF0F4]"
        >
          View all {node.nameEn}
          <ChevronRight size={13} aria-hidden />
        </Link>
      </div>
    </div>
  );
}

export type HeaderNavLink = { id: string; labelEn: string; href: string; openInNewTab: boolean };

export function SiteHeaderShell({ categories, headerLinks = [] }: { categories: CatalogCategory[]; headerLinks?: HeaderNavLink[] }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cartCount, setCartCount] = useState<number | null>(null);
  const [chatUnread, setChatUnread] = useState(0);
  // null = signed out. The header swaps its sign-in button for an account link
  // as soon as /api/auth/session reports a live httpOnly session cookie.
  const [viewer, setViewer] = useState<{ name: string; role: string } | null>(null);
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const [categoryScroll, setCategoryScroll] = useState({ overflow: false, left: false, right: false });
  const tree = categories.length ? buildCategoryTree(categories) : fallbackTree;

  const refreshCategoryScroll = useCallback(() => {
    const element = categoryScrollRef.current;
    if (!element) return;
    const max = element.scrollWidth - element.clientWidth;
    setCategoryScroll({
      overflow: max > 4,
      left: element.scrollLeft > 4,
      right: element.scrollLeft < max - 4,
    });
  }, []);

  useEffect(() => {
    refreshCategoryScroll();
    window.addEventListener("resize", refreshCategoryScroll);
    return () => window.removeEventListener("resize", refreshCategoryScroll);
  }, [refreshCategoryScroll, categories.length]);

  const scrollCategories = (direction: -1 | 1) => {
    const element = categoryScrollRef.current;
    if (!element) return;
    element.scrollBy({ left: direction * Math.max(260, element.clientWidth * 0.7), behavior: "smooth" });
  };

  const refreshCart = useCallback(async () => {
    try {
      const response = await fetch("/api/account/me/cart", { cache: "no-store" });
      if (!response.ok) {
        setCartCount(null);
        return;
      }
      const payload = (await response.json()) as { itemCount?: number; items?: unknown[] };
      setCartCount(typeof payload.itemCount === "number" ? payload.itemCount : (payload.items?.length ?? 0));
    } catch {
      setCartCount(null);
    }
  }, []);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart, pathname]);

  useEffect(() => {
    const handler = () => void refreshCart();
    window.addEventListener(CART_UPDATED_EVENT, handler);
    return () => window.removeEventListener(CART_UPDATED_EVENT, handler);
  }, [refreshCart]);

  const refreshChatUnread = useCallback(async () => {
    try {
      const response = await fetch("/api/chat/unread", { cache: "no-store" });
      if (!response.ok) {
        setChatUnread(0);
        return;
      }
      const payload = (await response.json()) as { unread?: number };
      setChatUnread(typeof payload.unread === "number" ? payload.unread : 0);
    } catch {
      setChatUnread(0);
    }
  }, []);

  useEffect(() => {
    void refreshChatUnread();
  }, [refreshChatUnread, pathname]);

  useEffect(() => {
    const handler = () => void refreshChatUnread();
    window.addEventListener(CHAT_UNREAD_EVENT, handler);
    return () => window.removeEventListener(CHAT_UNREAD_EVENT, handler);
  }, [refreshChatUnread]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store" });
        if (!response.ok) {
          if (active) setViewer(null);
          return;
        }
        const payload = (await response.json()) as { signedIn?: boolean; name?: string; role?: string };
        if (active) {
          setViewer(payload.signedIn ? { name: payload.name ?? "", role: payload.role ?? "CUSTOMER" } : null);
        }
      } catch {
        if (active) setViewer(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  const firstName = viewer?.name ? viewer.name.split(" ")[0] : "";
  // A seller or admin has its own home, so "account" must not send them to the
  // customer portal.
  const accountHref = viewer
    ? viewer.role === "SELLER"
      ? "/seller/dashboard"
      : viewer.role === "ADMIN" || viewer.role === "STAFF"
        ? "/admin"
        : "/account"
    : `/login?next=${encodeURIComponent(pathname || "/")}`;

  const isActive = (slug: string) => pathname === `/categories/${slug}` || pathname.startsWith(`/categories/${slug}/`);

  return (
    <>
      <div className="bg-[linear-gradient(90deg,#FF3F6C_0%,#FF905A_100%)] text-white">
        <div className="container-shell flex min-h-8 items-center justify-center gap-2 text-center text-[10px] font-bold uppercase tracking-[.12em] sm:text-[11px]">
          <Sparkles size={12} className="shrink-0" aria-hidden />
          <span>Thoughtful finds from approved sellers</span>
          <span className="hidden text-white/80 sm:inline">· Cash on delivery across Bangladesh</span>
        </div>
      </div>

      <header className="sticky top-0 z-40 border-b border-[#EAEAEC] bg-white shadow-[0_4px_12px_0_rgba(0,0,0,0.05)]">
        <div className="container-shell">
          <div className="flex h-14 items-center gap-2 sm:gap-3 lg:h-20 lg:gap-6">
            <button
              type="button"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              onClick={() => setMenuOpen((value) => !value)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] text-[#282C3F] transition hover:bg-[#F5F5F6] lg:hidden"
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>

            <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="ANAN home">
              <span
                className="grid h-7 w-7 place-items-center rounded-[6px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-[15px] font-black leading-none text-white sm:h-9 sm:w-9 sm:text-[19px] lg:h-10 lg:w-10 lg:text-[21px]"
                aria-hidden
              >
                A
              </span>
              <span className="text-[19px] font-extrabold uppercase leading-none tracking-[-.5px] text-[#282C3F] sm:text-[22px] lg:text-[24px]">
                ANAN
              </span>
            </Link>

            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <form
                action="/products"
                role="search"
                className="hidden h-10 w-[220px] items-center gap-2 rounded-[4px] bg-[#F5F5F6] px-3 transition focus-within:bg-white focus-within:ring-1 focus-within:ring-[#EAEAEC] xl:flex xl:w-[300px]"
              >
                <Search size={16} className="shrink-0 text-[#5F636E]" aria-hidden />
                <input
                  name="q"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label="Search products"
                  placeholder="Search for products, brands and more"
                  className="w-full bg-transparent text-[13px] text-[#282C3F] outline-none placeholder:text-[#5F636E]"
                />
              </form>

              <button
                type="button"
                onClick={() => setSearchOpen((value) => !value)}
                aria-label="Search products"
                aria-expanded={searchOpen}
                className="grid h-9 w-9 place-items-center rounded-[4px] text-[#535766] transition hover:text-[#C21847] xl:hidden"
              >
                <Search size={19} />
              </button>
              <Link
                href="/sell"
                className="hidden rounded-[4px] border border-[#D4D5D9] px-3 py-2 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#282C3F] xl:inline-flex"
              >
                Sell on ANAN
              </Link>
              <Link
                href="/wishlist"
                aria-label="Wishlist"
                className="hidden h-9 items-center gap-1.5 px-2 text-[#535766] transition hover:text-[#C21847] sm:flex"
              >
                <Heart size={19} />
                <span className="hidden text-[11px] font-bold uppercase tracking-[.03em] xl:inline">Wishlist</span>
              </Link>
              <Link
                href={accountHref}
                aria-label={viewer ? "Your account" : "Sign in"}
                className="flex h-9 items-center gap-1.5 px-2 text-[#535766] transition hover:text-[#C21847]"
              >
                <UserRound size={19} />
                <span className="hidden max-w-[110px] truncate text-[11px] font-bold uppercase tracking-[.03em] xl:inline">
                  {viewer ? firstName || "Profile" : "Sign in"}
                </span>
              </Link>
              <Link
                href="/chat"
                aria-label={chatUnread ? `Messages, ${chatUnread} unread` : "Messages"}
                className="relative grid h-9 w-9 place-items-center text-[#535766] transition hover:text-[#C21847]"
              >
                <MessageCircle size={19} />
                {chatUnread > 0 ? (
                  <span className="absolute -right-0.5 top-0 grid h-[16px] min-w-[16px] place-items-center rounded-full bg-[#D61C4E] hover:bg-[#C21847] px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {chatUnread > 9 ? "9+" : chatUnread}
                  </span>
                ) : null}
              </Link>
              <Link
                href="/cart"
                aria-label={cartCount ? `Shopping bag, ${cartCount} items` : "Shopping bag"}
                className="relative grid h-9 w-9 place-items-center text-[#535766] transition hover:text-[#C21847]"
              >
                <ShoppingBag size={20} />
                {cartCount !== null && cartCount > 0 ? (
                  <span className="absolute -right-0.5 top-0 grid h-[16px] min-w-[16px] place-items-center rounded-full bg-[#D61C4E] hover:bg-[#C21847] px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {cartCount > 9 ? "9+" : cartCount}
                  </span>
                ) : null}
              </Link>
            </div>
          </div>

          <nav aria-label="Browse" className="hidden border-t border-[#EAEAEC] lg:block">
            <div className="flex items-center">
              <div className="relative min-w-0 flex-1">
                <div
                  ref={categoryScrollRef}
                  onScroll={refreshCategoryScroll}
                  className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  <div className="flex min-w-max items-center">
                  <ul className="flex items-center">
                    {tree.map((node) => (
                      <li key={node.id} className="group/menu static">
                        <Link
                          href={`/categories/${encodeURIComponent(node.slug)}`}
                          aria-current={isActive(node.slug) ? "page" : undefined}
                          className={`inline-flex h-10 shrink-0 items-center px-2 text-[11.5px] font-bold uppercase tracking-[.03em] transition ${
                            isActive(node.slug)
                              ? "border-b-2 border-[#FF3F6C] text-[#C21847]"
                              : "border-b-2 border-transparent text-[#282C3F] hover:text-[#C21847]"
                          }`}
                        >
                          {node.nameEn}
                        </Link>
                        <div className="invisible absolute inset-x-0 top-full z-40 opacity-0 transition-opacity duration-150 group-hover/menu:visible group-hover/menu:opacity-100 group-focus-within/menu:visible group-focus-within/menu:opacity-100">
                          <MegaPanel node={node} />
                        </div>
                      </li>
                    ))}
                  </ul>

                  <span className="mx-2.5 h-4 w-px shrink-0 bg-[#EAEAEC]" aria-hidden />

                  <ul className="flex shrink-0 items-center gap-3.5 pr-2">
                    {[
                      { label: "New in", href: "/products" },
                      { label: "Digital", href: "/digital" },
                      { label: "Deals", href: "/deals" },
                      { label: "Stores", href: "/stores" },
                      { label: "Social", href: "/social" },
                      // CMS-published header links join the fixed set only
                      // when an admin publishes them; no CMS rows = no change.
                      ...headerLinks.map((link) => ({ label: link.labelEn, href: link.href, openInNewTab: link.openInNewTab })),
                    ].map((link) => (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          {...("openInNewTab" in link && link.openInNewTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                          className="inline-flex h-10 shrink-0 items-center whitespace-nowrap text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:text-[#C21847]"
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  </div>
                </div>
                <div
                  aria-hidden
                  className={`pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-white to-transparent transition-opacity ${categoryScroll.left ? "opacity-100" : "opacity-0"}`}
                />
                <div
                  aria-hidden
                  className={`pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-white to-transparent transition-opacity ${categoryScroll.right ? "opacity-100" : "opacity-0"}`}
                />
              </div>

              <div className="flex shrink-0 items-center border-l border-[#EAEAEC] pl-2">
                {categoryScroll.overflow ? (
                  <div className="mr-1 flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => scrollCategories(-1)}
                      disabled={!categoryScroll.left}
                      aria-label="Scroll categories left"
                      className="grid h-7 w-7 place-items-center rounded-full border border-[#EAEAEC] text-[#535766] transition hover:border-[#D4D5D9] hover:bg-[#F5F5F6] disabled:cursor-default disabled:opacity-35"
                    >
                      <ChevronLeft size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollCategories(1)}
                      disabled={!categoryScroll.right}
                      aria-label="Scroll categories right"
                      className="grid h-7 w-7 place-items-center rounded-full border border-[#EAEAEC] text-[#535766] transition hover:border-[#D4D5D9] hover:bg-[#F5F5F6] disabled:cursor-default disabled:opacity-35"
                    >
                      <ChevronRight size={14} aria-hidden />
                    </button>
                  </div>
                ) : null}
                <Link
                  href="/categories"
                  className="inline-flex h-10 shrink-0 items-center whitespace-nowrap px-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] hover:underline"
                >
                  All categories
                </Link>
              </div>
            </div>
          </nav>

          {searchOpen ? (
            <form action="/products" role="search" className="pb-2.5 xl:hidden">
              <div className="flex h-10 items-center gap-2 rounded-[4px] bg-[#F5F5F6] px-3 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#EAEAEC]">
                <Search size={16} className="text-[#5F636E]" aria-hidden />
                <input
                  name="q"
                  autoFocus
                  aria-label="Search products"
                  placeholder="Search for products, brands and more"
                  className="w-full bg-transparent text-[13px] outline-none placeholder:text-[#5F636E]"
                />
              </div>
            </form>
          ) : null}
        </div>

        {menuOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
              className="absolute inset-0 bg-black/50"
            />
            <div
              id="mobile-menu"
              role="dialog"
              aria-modal="true"
              aria-label="Main menu"
              className="absolute inset-y-0 left-0 flex w-[80%] max-w-[340px] flex-col overflow-y-auto bg-white"
            >
              <div className="bg-[linear-gradient(90deg,#FF3F6C_0%,#FF905A_100%)] px-4 py-5 text-white">
                <p className="text-[10px] font-bold uppercase tracking-[.14em] text-white/90">
                  {viewer ? `Hi, ${firstName || "there"}` : "Welcome to ANAN"}
                </p>
                <Link href={accountHref} className="mt-2 inline-flex items-center gap-2 text-sm font-bold">
                  <UserRound size={16} aria-hidden /> {viewer ? "My account" : "Login / Sign up"}
                </Link>
                <p className="mt-1 text-[11px] text-white/90">
                  {viewer ? "Orders, wishlist and messages are all here." : "Track orders, save wishlists and check out faster."}
                </p>
              </div>

              <nav aria-label="Mobile categories" className="flex-1 px-2 py-3">
                {tree.map((node) => (
                  <details key={node.id} className="border-b border-[#EAEAEC]">
                    <summary className="flex min-h-11 items-center justify-between gap-2 px-2 text-[13px] font-bold uppercase tracking-[.03em] text-[#282C3F]">
                      {node.nameEn}
                      <ChevronRight size={15} className="shrink-0 text-[#5F636E]" aria-hidden />
                    </summary>
                    <div className="pb-3">
                      <Link
                        href={`/categories/${encodeURIComponent(node.slug)}`}
                        className="block px-4 py-2 text-[12px] font-bold text-[#C21847]"
                      >
                        Shop all {node.nameEn}
                      </Link>
                      {node.children.map((child) => (
                        <div key={child.id} className="mt-1">
                          <Link
                            href={`/categories/${encodeURIComponent(child.slug)}`}
                            className="block px-4 py-1.5 text-[12.5px] font-bold text-[#282C3F]"
                          >
                            {child.nameEn}
                          </Link>
                          {child.children.length ? (
                            <div className="flex flex-wrap gap-x-3 gap-y-1 px-4 pb-2">
                              {child.children.map((leaf) => (
                                <Link
                                  key={leaf.id}
                                  href={`/categories/${encodeURIComponent(leaf.slug)}`}
                                  className="text-[12px] text-[#535766]"
                                >
                                  {leaf.nameEn}
                                </Link>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </nav>

              <div className="border-t border-[#EAEAEC] px-2 py-3">
                {[
                  { label: "My orders", href: "/orders", icon: Package },
                  { label: "Messages", href: "/chat", icon: MessageCircle },
                  { label: "Wishlist", href: "/wishlist", icon: Heart },
                  { label: "Social Studio", href: "/social", icon: Sparkles },
                  { label: "Digital store", href: "/digital", icon: Ticket },
                  { label: "Sell on ANAN", href: "/sell", icon: Store },
                  { label: "Contact us", href: "/help#contact", icon: HelpCircle },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex min-h-10 items-center gap-2.5 rounded-[4px] px-2 text-[12.5px] font-semibold text-[#535766] hover:bg-[#F5F5F6]"
                  >
                    <item.icon size={15} className="text-[#5F636E]" aria-hidden /> {item.label}
                  </Link>
                ))}
                <Link href="/cart" className="cta-primary mt-2 w-full">
                  <ShoppingBag size={14} aria-hidden /> View bag{cartCount ? ` (${cartCount})` : ""}
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </header>
    </>
  );
}
