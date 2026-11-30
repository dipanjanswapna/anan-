"use client";

import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Children, useRef, type ReactNode } from "react";

export function ProductRail({
  eyebrow,
  title,
  detail,
  href,
  linkLabel = "View all",
  children,
}: {
  eyebrow?: string;
  title: string;
  detail?: string;
  href?: string;
  linkLabel?: string;
  children: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const items = Children.toArray(children);

  const scroll = (direction: 1 | -1) => {
    const element = trackRef.current;
    if (!element) return;
    element.scrollBy({
      left: direction * Math.max(240, Math.min(640, element.clientWidth * 0.85)),
      behavior: "smooth",
    });
  };

  return (
    <section>
      <div className="mb-4 flex items-end justify-between gap-3 sm:mb-6">
        <div className="min-w-0">
          {eyebrow ? <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">{eyebrow}</p> : null}
          <h2 className="text-[20px] font-bold tracking-[.01em] text-[#282C3F] sm:text-[24px]">{title}</h2>
          {detail ? <p className="mt-1 text-[12px] text-[#535766] sm:text-[13px]">{detail}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {href ? (
            <Link href={href} className="hidden items-center gap-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] transition hover:gap-2 sm:flex">
              {linkLabel} <ArrowRight size={15} aria-hidden />
            </Link>
          ) : null}
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => scroll(-1)}
              aria-label={`Scroll ${title} backwards`}
              className="grid h-9 w-9 place-items-center rounded-full border border-[#EAEAEC] bg-white text-[#535766] transition hover:border-[#282C3F] hover:text-[#282C3F]"
            >
              <ChevronLeft size={16} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => scroll(1)}
              aria-label={`Scroll ${title} forwards`}
              className="grid h-9 w-9 place-items-center rounded-full border border-[#EAEAEC] bg-white text-[#535766] transition hover:border-[#282C3F] hover:text-[#282C3F]"
            >
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
        </div>
      </div>
      {/* Mobile shows exactly two cards per view; the rest scrolls horizontally.
          Proximity snapping keeps a swipe from yanking a card out of alignment. */}
      <div
        ref={trackRef}
        className="soft-scrollbar -mx-3 flex snap-x snap-proximity gap-2.5 overflow-x-auto scroll-px-3 px-3 pb-2 sm:mx-0 sm:snap-mandatory sm:gap-4 sm:px-0"
      >
        {items.map((child, index) => (
          <div
            key={index}
            className="w-[calc(50%-5px)] min-w-0 shrink-0 snap-start sm:w-[calc(33.333%-11px)] lg:w-[calc(25%-12px)] xl:w-[calc(20%-13px)]"
          >
            {child}
          </div>
        ))}
      </div>
      {href ? (
        <Link href={href} className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] sm:hidden">
          {linkLabel} <ArrowRight size={14} aria-hidden />
        </Link>
      ) : null}
    </section>
  );
}
