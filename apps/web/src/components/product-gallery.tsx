"use client";

import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type GalleryImage = { url: string | null; altText: string; isPrimary?: boolean; colorName?: string | null };

/**
 * Product media per the brand guidelines:
 * - desktop: two-column grid of 3:4 images with a light hover zoom;
 * - mobile: full-width swipe carousel with dot indicators;
 * - either: full-screen lightbox with keyboard support.
 */
export function ProductGallery({
  images,
  name,
  fallbackClass,
  showColourLabel = false,
}: {
  images: GalleryImage[];
  name: string;
  fallbackClass: string;
  /** Labels each photo with its colourway when a product has several colours. */
  showColourLabel?: boolean;
}) {
  const usable = images.filter(
    (image): image is { url: string; altText: string; isPrimary?: boolean; colorName?: string | null } => Boolean(image.url),
  );
  const imageKey = usable.map((image) => image.url).join("|");
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [mounted, setMounted] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    setActive(0);
    trackRef.current?.scrollTo({ left: 0 });
  }, [imageKey]);

  useEffect(() => {
    if (!lightbox) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(false);
      if (event.key === "ArrowRight") setActive((index) => (index + 1) % usable.length);
      if (event.key === "ArrowLeft") setActive((index) => (index - 1 + usable.length) % usable.length);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [lightbox, usable.length]);

  if (!usable.length) {
    return (
      <div className={`flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-[4px] border border-[#EAEAEC] ${fallbackClass}`}>
        <div className="flex flex-col items-center gap-3">
          <ImageOff size={64} strokeWidth={0.9} aria-hidden />
          <span className="text-[11px] font-semibold">The seller has not published a photo yet</span>
        </div>
      </div>
    );
  }

  const step = (direction: 1 | -1) => setActive((index) => (index + direction + usable.length) % usable.length);

  const goTo = (index: number) => {
    setActive(index);
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
  };

  return (
    <div className="min-w-0">
      {/* Mobile: swipe carousel */}
      <div className="sm:hidden">
        <div
          ref={trackRef}
          onScroll={(event) => {
            const track = event.currentTarget;
            if (!track.clientWidth) return;
            setActive(Math.round(track.scrollLeft / track.clientWidth));
          }}
          className="soft-scrollbar flex snap-x snap-mandatory overflow-x-auto"
          aria-label={`${name} photos`}
        >
          {usable.map((image, index) => (
            <button
              key={`${image.url}-${index}`}
              type="button"
              onClick={() => setLightbox(true)}
              aria-label={`Open photo ${index + 1} of ${usable.length} full screen`}
              className="relative w-full shrink-0 snap-center"
            >
              {/* intentionally: next/image rule suppressed */}
              <img
                src={image.url}
                alt={image.altText || `${name} photo ${index + 1}`}
                className="aspect-[3/4] w-full object-cover"
                loading={index === 0 ? "eager" : "lazy"}
              />
              {showColourLabel && image.colorName ? (
                <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] shadow-sm">
                  {image.colorName}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {usable.length > 1 ? (
          <div className="mt-2 flex items-center justify-center gap-1.5" role="tablist" aria-label="Photo selector">
            {usable.map((image, index) => (
              <button
                key={`dot-${image.url}-${index}`}
                type="button"
                role="tab"
                aria-selected={index === active}
                aria-label={`Photo ${index + 1}`}
                onClick={() => goTo(index)}
                className={`h-1.5 rounded-pill transition-all ${
                  index === active ? "w-4 bg-[#D61C4E] hover:bg-[#C21847]" : "w-1.5 bg-[#D4D5D9]"
                }`}
              />
            ))}
          </div>
        ) : null}
      </div>

      {/* Desktop: default picture first, thumbnail strip selects the main image */}
      <div className="hidden gap-2.5 sm:grid sm:grid-cols-[68px_minmax(0,1fr)] sm:items-start">
        {usable.length > 1 ? (
          <div className="soft-scrollbar grid max-h-[520px] gap-2 overflow-y-auto pr-0.5" role="tablist" aria-label={`${name} photo thumbnails`}>
            {usable.map((image, index) => (
              <button
                key={`thumb-${image.url}-${index}`}
                type="button"
                role="tab"
                aria-selected={index === active}
                aria-label={`Show photo ${index + 1} of ${usable.length}`}
                onClick={() => setActive(index)}
                className={`overflow-hidden rounded-[4px] border bg-[#F5F5F6] transition ${
                  index === active ? "border-[#FF3F6C] ring-1 ring-[#FF3F6C]" : "border-[#EAEAEC] hover:border-[#282C3F]"
                }`}
              >
                {/* intentionally: next/image rule suppressed */}
                <img src={image.url} alt={image.altText || `${name} thumbnail ${index + 1}`} className="aspect-[3/4] w-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => setLightbox(true)}
          aria-label={`Open ${name} photo ${active + 1} full screen`}
          className={`group relative aspect-[3/4] overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] ${usable.length > 1 ? "" : "sm:col-span-2"}`}
        >
          {/* intentionally: next/image rule suppressed */}
          <img
            src={usable[Math.min(active, usable.length - 1)]?.url}
            alt={usable[Math.min(active, usable.length - 1)]?.altText || `${name} photo ${active + 1}`}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110"
            loading="eager"
          />
          {showColourLabel && usable[Math.min(active, usable.length - 1)]?.colorName ? (
            <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] shadow-sm">
              {usable[Math.min(active, usable.length - 1)]?.colorName}
            </span>
          ) : null}
          <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-white/90 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.05em] text-[#282C3F] shadow-sm">
            {active + 1} / {usable.length} · Click to zoom
          </span>
        </button>
      </div>

      {mounted && lightbox
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${name} photo ${active + 1} of ${usable.length}`}
              className="fixed inset-0 z-[90] flex items-center justify-center bg-[#282C3F]/95 p-4"
            >
              <button
                type="button"
                onClick={() => setLightbox(false)}
                aria-label="Close full screen photo"
                className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
              >
                <X size={20} aria-hidden />
              </button>
              {/* intentionally: next/image rule suppressed */}
              <img
                src={usable[active].url}
                alt={usable[active].altText || name}
                className="max-h-[86dvh] max-w-full rounded-[4px] object-contain"
              />
              {usable.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => step(-1)}
                    aria-label="Previous photo"
                    className="absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 sm:left-6"
                  >
                    <ChevronLeft size={20} aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => step(1)}
                    aria-label="Next photo"
                    className="absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 sm:right-6"
                  >
                    <ChevronRight size={20} aria-hidden />
                  </button>
                  <p className="absolute bottom-5 left-1/2 -translate-x-1/2 text-xs font-bold text-white/70">
                    {active + 1} / {usable.length}
                  </p>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
