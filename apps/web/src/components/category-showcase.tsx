"use client";

import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { CatalogCategory } from "@/lib/category-tree";

const categoryArt: Record<string, { image: string; alt: string }> = {
  electronics: {
    image: "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=700&q=80",
    alt: "Desk with electronics and accessories",
  },
  fashion: {
    image: "https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=700&q=80",
    alt: "Clothing rail in a bright studio",
  },
  beauty: {
    image: "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=700&q=80",
    alt: "Skincare and beauty products",
  },
  "home-kitchen": {
    image: "https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=700&q=80",
    alt: "Modern kitchen with warm wood details",
  },
  grocery: {
    image: "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=700&q=80",
    alt: "Fresh groceries in a market",
  },
  books: {
    image: "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=700&q=80",
    alt: "Stack of books on a table",
  },
  "ai-software": {
    image: "https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=700&q=80",
    alt: "Abstract digital network illustration",
  },
  gaming: {
    image: "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=700&q=80",
    alt: "Game controller on a desk",
  },
  "gift-cards-vouchers": {
    image: "https://images.unsplash.com/photo-1513885535751-8b9238bd345a?auto=format&fit=crop&w=700&q=80",
    alt: "Wrapped gift with ribbon",
  },
};

/** Auto-scroll speed in pixels per frame (~30px/s at 60fps). */
const AUTO_SCROLL_STEP = 0.5;
/** How long a tap, swipe or wheel gesture suspends auto-scrolling. */
const INTERACTION_PAUSE_MS = 2500;

/**
 * The "Shop by category" rail shared by the storefront home page and the
 * categories page. Every mother category is rendered as a card in one
 * horizontally scrolling row: the arrow buttons scroll it smoothly and, while
 * the visitor is not interacting with it, the rail scrolls itself (ping-pong,
 * so it never jumps back). `prefers-reduced-motion` disables the self-scroll.
 */
export function CategoryShowcase({
  categories,
  href = "/categories",
  linkLabel = "All categories",
  title = "Find your something",
  detail = "A little inspiration for every part of your day.",
  showHeading = false,
  fallback,
}: {
  categories: CatalogCategory[];
  href?: string;
  linkLabel?: string;
  title?: string;
  detail?: string;
  showHeading?: boolean;
  fallback?: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const hoveredRef = useRef(false);
  const pausedUntilRef = useRef(0);
  const [overflowing, setOverflowing] = useState(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  const measure = useCallback(() => {
    const element = trackRef.current;
    if (!element) return;
    const max = element.scrollWidth - element.clientWidth;
    setOverflowing(max > 8);
    setAtStart(element.scrollLeft <= 2);
    setAtEnd(element.scrollLeft >= max - 2);
  }, []);

  useEffect(() => {
    const element = trackRef.current;
    if (!element) return;

    const pause = () => {
      pausedUntilRef.current = Date.now() + INTERACTION_PAUSE_MS;
    };
    const hold = () => {
      hoveredRef.current = true;
    };
    const release = () => {
      hoveredRef.current = false;
    };

    element.addEventListener("pointerenter", hold);
    element.addEventListener("pointerleave", release);
    element.addEventListener("pointerdown", pause);
    element.addEventListener("focusin", hold);
    element.addEventListener("focusout", release);
    element.addEventListener("wheel", pause, { passive: true });
    element.addEventListener("touchstart", pause, { passive: true });
    element.addEventListener("touchmove", pause, { passive: true });
    element.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    measure();

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let direction: 1 | -1 = 1;

    if (!reducedMotion) {
      const step = () => {
        frame = window.requestAnimationFrame(step);
        const max = element.scrollWidth - element.clientWidth;
        if (max <= 8 || document.hidden) return;
        if (hoveredRef.current || Date.now() < pausedUntilRef.current) return;
        if (direction === 1 && element.scrollLeft >= max - 1) direction = -1;
        else if (direction === -1 && element.scrollLeft <= 1) direction = 1;
        element.scrollLeft += direction * AUTO_SCROLL_STEP;
      };
      frame = window.requestAnimationFrame(step);
    }

    return () => {
      window.cancelAnimationFrame(frame);
      element.removeEventListener("pointerenter", hold);
      element.removeEventListener("pointerleave", release);
      element.removeEventListener("pointerdown", pause);
      element.removeEventListener("focusin", hold);
      element.removeEventListener("focusout", release);
      element.removeEventListener("wheel", pause);
      element.removeEventListener("touchstart", pause);
      element.removeEventListener("touchmove", pause);
      element.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  const scrollByPage = (sign: 1 | -1) => {
    const element = trackRef.current;
    if (!element) return;
    pausedUntilRef.current = Date.now() + INTERACTION_PAUSE_MS;
    element.scrollBy({
      left: sign * Math.max(240, Math.min(720, element.clientWidth * 0.85)),
      behavior: "smooth",
    });
  };

  const roots = categories.filter((category) => category.parentId === null);
  if (!roots.length) return <>{fallback}</>;

  const childrenOf = (parentId: string) =>
    categories
      .filter((category) => category.parentId === parentId)
      .slice(0, 3)
      .map((category) => category.nameEn);

  const toolbar = (
    <div className="flex shrink-0 items-center gap-2">
      {showHeading && href ? (
        <Link
          href={href}
          className="hidden items-center gap-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] transition hover:gap-2 sm:flex"
        >
          {linkLabel} <ArrowRight size={15} aria-hidden />
        </Link>
      ) : null}
      {overflowing ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollByPage(-1)}
            disabled={atStart}
            aria-label="Scroll categories backwards"
            className="grid h-9 w-9 place-items-center rounded-full border border-[#EAEAEC] bg-white text-[#535766] transition hover:border-[#282C3F] hover:text-[#282C3F] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={16} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => scrollByPage(1)}
            disabled={atEnd}
            aria-label="Scroll categories forwards"
            className="grid h-9 w-9 place-items-center rounded-full border border-[#EAEAEC] bg-white text-[#535766] transition hover:border-[#282C3F] hover:text-[#282C3F] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div>
      {showHeading ? (
        <div className="mb-4 flex items-end justify-between gap-3 sm:mb-6">
          <div className="min-w-0">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">Shop by category</p>
            <h2 className="text-[20px] font-bold tracking-[.01em] text-[#282C3F] sm:text-[24px]">{title}</h2>
            <p className="mt-1 text-[12px] text-[#535766] sm:text-[13px]">{detail}</p>
          </div>
          {toolbar}
        </div>
      ) : (
        <div className="mb-2 flex items-center justify-end">{toolbar}</div>
      )}

      <div
        ref={trackRef}
        role="region"
        aria-label="Shop by category"
        tabIndex={0}
        className="soft-scrollbar -mx-3 flex snap-x snap-proximity gap-2.5 overflow-x-auto scroll-px-3 px-3 pb-2 sm:mx-0 sm:gap-4 sm:scroll-px-0 sm:px-0"
      >
        {Children.toArray(
          roots.map((category) => {
            const art = categoryArt[category.slug];
            const childNames = childrenOf(category.id);
            return (
              <Link
                key={category.id}
                href={`/categories/${encodeURIComponent(category.slug)}`}
                className="group block w-[calc(50%-5px)] shrink-0 snap-start overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:w-[calc(33.333%-11px)] lg:w-[calc(20%-13px)]"
              >
                <span className="relative block aspect-square w-full overflow-hidden bg-[#F5F5F6]">
                  {art ? (
                    // Remote category art is intentional: these tiles have no local asset pipeline yet.
                    <img
                      src={art.image}
                      alt={art.alt}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-[#FFF0F4] text-2xl font-bold text-[#FF3F6C]">
                      {category.nameEn.charAt(0)}
                    </span>
                  )}
                  <span className="absolute right-1.5 top-1.5 rounded-[3px] bg-white/95 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[.03em] text-[#535766]">
                    {category.productCount} {category.productCount === 1 ? "item" : "items"}
                  </span>
                </span>
                <span className="block px-2 py-2.5 text-center">
                  <span className="block truncate text-[12px] font-bold uppercase tracking-[.03em] text-[#282C3F] group-hover:text-[#FF3F6C] sm:text-[13px]">
                    {category.nameEn}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-[#94969F]">
                    {childNames.length ? childNames.join(" · ") : category.nameBn ?? `${category.productCount} items`}
                  </span>
                </span>
              </Link>
            );
          }),
        )}
      </div>

      {href ? (
        <Link
          href={href}
          className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] sm:hidden"
        >
          {linkLabel} <ArrowRight size={14} aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}
