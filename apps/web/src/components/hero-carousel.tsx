"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Image-only hero banner.
 *
 * All copy and offers live inside the artwork, so the slide itself is a plain
 * link. The banner keeps one 16:5 ratio on every screen (wide and flat on
 * desktop, small and flat on mobile), with dots underneath and arrows that
 * only appear on desktop hover.
 */
export type HeroSlide = {
  id: string;
  /** Where the whole banner links to. */
  href: string;
  image: string;
  imageAlt: string;
  /** Accessible name for the link, e.g. "Winter edit — shop the collection". */
  label: string;
};

const AUTOPLAY_MS = 4500;

export function HeroCarousel({ slides }: { slides: HeroSlide[] }) {
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);
  const swipeStart = useRef<number | null>(null);

  const go = useCallback(
    (next: number) => {
      if (count === 0) return;
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const update = () => setPageHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (paused || reducedMotion || pageHidden || count < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % count), AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [paused, reducedMotion, pageHidden, count]);

  if (count === 0) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured promotions"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          go(index + 1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          go(index - 1);
        }
      }}
    >
      <div
        className="group relative isolate overflow-hidden rounded-lg bg-[#F5F5F6] sm:rounded-none"
        onPointerDown={(event) => {
          if (event.pointerType === "mouse") return;
          swipeStart.current = event.clientX;
        }}
        onPointerUp={(event) => {
          if (swipeStart.current === null) return;
          const distance = event.clientX - swipeStart.current;
          swipeStart.current = null;
          if (Math.abs(distance) > 36) go(index + (distance < 0 ? 1 : -1));
        }}
        onPointerCancel={() => {
          swipeStart.current = null;
        }}
        style={{ touchAction: "pan-y" }}
      >
        <div
          className="flex transition-transform duration-500 ease-[cubic-bezier(.22,.61,.36,1)] motion-reduce:transition-none"
          style={{ transform: `translate3d(-${index * 100}%, 0, 0)` }}
        >
          {slides.map((slide, slideIndex) => {
            const active = slideIndex === index;
            return (
              <div key={slide.id} className="w-full shrink-0 aspect-[16/5]">
                <Link
                  href={slide.href}
                  aria-label={slide.label}
                  aria-hidden={!active}
                  tabIndex={active ? 0 : -1}
                  className="relative block aspect-[16/5] w-full overflow-hidden bg-[#F5F5F6] focus-visible:outline-none"
                >
                  {/* intentionally: next/image rule suppressed */}
                  <img
                    src={slide.image}
                    alt={slide.imageAlt}
                    width={1440}
                    height={450}
                    loading={slideIndex === 0 ? "eager" : "lazy"}
                    fetchPriority={slideIndex === 0 ? "high" : "auto"}
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </Link>
              </div>
            );
          })}
        </div>

        {/* Desktop-only arrows, revealed on hover */}
        {count > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(index - 1)}
              aria-label="Previous banner"
              className="absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/80 text-[#282C3F] opacity-0 shadow-sm backdrop-blur transition hover:bg-white focus-visible:opacity-100 group-hover:opacity-100 sm:grid"
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => go(index + 1)}
              aria-label="Next banner"
              className="absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/80 text-[#282C3F] opacity-0 shadow-sm backdrop-blur transition hover:bg-white focus-visible:opacity-100 group-hover:opacity-100 sm:grid"
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </>
        ) : null}
      </div>

      {count > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-1.5">
          {slides.map((slide, slideIndex) => {
            const active = slideIndex === index;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => go(slideIndex)}
                aria-label={`Go to banner ${slideIndex + 1}: ${slide.label}`}
                aria-current={active ? "true" : undefined}
                className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${
                  active ? "bg-[#D61C4E] hover:bg-[#C21847]" : "bg-[#D4D5D9] hover:bg-[#5F636E]"
                }`}
              style={active ? { transform: "scaleX(2.67)", transformOrigin: "left" } : undefined}
              >
                <span className="sr-only">Banner {slideIndex + 1}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <p className="sr-only" aria-live="polite">
        Banner {index + 1} of {count}: {slides[index]?.label}
      </p>
    </section>
  );
}
