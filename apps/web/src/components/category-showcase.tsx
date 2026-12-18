"use client";

import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { CatalogCategory } from "@/lib/category-tree";

/**
 * Tile artwork comes from the category row (`imageUrl`) so an Admin can add a
 * category and see it on the storefront without a code change. Categories
 * without artwork fall back to a deterministic tint plus the initial letter.
 */
const fallbackTints = ["#FFF0F4", "#F1F5FF", "#F3FAF4", "#FFF7E8", "#F6F1FF"];

function fallbackTint(slug: string) {
  let hash = 0;
  for (const character of slug) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_003;
  return fallbackTints[hash % fallbackTints.length];
}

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
  grid = false,
  fallback,
}: {
  categories: CatalogCategory[];
  href?: string;
  linkLabel?: string;
  title?: string;
  detail?: string;
  showHeading?: boolean;
  grid?: boolean;
  fallback?: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const hoveredRef = useRef(false);
  const pausedUntilRef = useRef(0);
  /** Sub-pixel scroll position; scrollLeft alone rounds and would stall the rail. */
  const autoPositionRef = useRef(0);
  const [overflowing, setOverflowing] = useState(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  const measure = useCallback(() => {
    const element = trackRef.current;
    if (!element) return;
    const max = element.scrollWidth - element.clientWidth;
    autoPositionRef.current = element.scrollLeft;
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
        autoPositionRef.current += direction * AUTO_SCROLL_STEP;
        element.scrollLeft = autoPositionRef.current;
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
          className="hidden items-center gap-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] transition hover:gap-2 sm:flex"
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
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[.18em] text-[#C21847]">Shop by category</p>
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
        tabIndex={grid ? undefined : 0}
        className={
          grid
            ? "grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5"
            : "soft-scrollbar -mx-3 flex gap-2.5 overflow-x-auto px-3 pb-2 sm:mx-0 sm:gap-4 sm:px-0"
        }
      >
        {Children.toArray(
          roots.map((category) => {
            const art = category.imageUrl
              ? { image: category.imageUrl, alt: `${category.nameEn} category` }
              : null;
            const childNames = childrenOf(category.id);
            return (
              <Link
                key={category.id}
                href={`/categories/${encodeURIComponent(category.slug)}`}
                className={
                  grid
                    ? "group block w-full overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)]"
                    : "group block w-[calc(50%-5px)] shrink-0 overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,0.07)] sm:w-[calc(33.333%-11px)] lg:w-[calc(20%-13px)]"
                }
              >
                <span className="relative block aspect-square w-full overflow-hidden bg-[#F5F5F6]">
                  {art ? (
                    <img
                      src={art.image}
                      alt={art.alt}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
                    />
                  ) : (
                    <span
                      className="flex h-full w-full items-center justify-center text-2xl font-bold text-[#C21847]"
                      style={{ backgroundColor: fallbackTint(category.slug) }}
                    >
                      {category.nameEn.charAt(0)}
                    </span>
                  )}
                  <span className="absolute right-1.5 top-1.5 rounded-[3px] bg-white/95 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[.03em] text-[#535766]">
                    {category.productCount} {category.productCount === 1 ? "item" : "items"}
                  </span>
                </span>
                <span className="block px-2 py-2.5 text-center">
                  <span className="block truncate text-[12px] font-bold uppercase tracking-[.03em] text-[#282C3F] group-hover:text-[#C21847] sm:text-[13px]">
                    {category.nameEn}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-[#5F636E]">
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
          className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#C21847] sm:hidden"
        >
          {linkLabel} <ArrowRight size={14} aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}
