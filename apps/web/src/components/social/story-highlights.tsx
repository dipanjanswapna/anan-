"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, ShoppingBag, X } from "lucide-react";
import { useEffect, useState } from "react";

type Story = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  caption: string | null;
  storyType?: "MEDIA" | "TEXT";
  textContent?: string | null;
  backgroundColor?: string | null;
  createdAt: string;
  product?: { id: string; nameEn: string; slug: string; pricePaisa: string; seller: { storeName: string } } | null;
};
type Highlight = { id: string; title: string; coverUrl: string | null; stories: Story[] };

export function StoryHighlights({ handle }: { handle: string }) {
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [active, setActive] = useState<{ highlight: number; story: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/social/highlights/${encodeURIComponent(handle)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((data: Highlight[]) => { if (!cancelled) setHighlights(Array.isArray(data) ? data : []); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [handle]);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
      if (event.key === "ArrowRight") move(active, 1);
      if (event.key === "ArrowLeft") move(active, -1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  if (!highlights.length) return null;

  function move(position: { highlight: number; story: number }, direction: 1 | -1) {
    const highlight = highlights[position.highlight];
    if (!highlight) return;
    const next = position.story + direction;
    if (next >= 0 && next < highlight.stories.length) { setActive({ ...position, story: next }); return; }
    const nextHighlight = position.highlight + direction;
    if (nextHighlight >= 0 && nextHighlight < highlights.length) setActive({ highlight: nextHighlight, story: 0 });
    else setActive(null);
  }

  const group = active ? highlights[active.highlight] : null;
  const story = group && active ? group.stories[active.story] : null;

  return (
    <>
      <section aria-label="Story highlights" className="border-b border-[#F5F5F6] px-4 py-3">
        <div className="soft-scrollbar flex gap-4 overflow-x-auto pb-1">
          {highlights.map((highlight, index) => {
            const cover = highlight.coverUrl || highlight.stories.find((item) => item.storyType !== "TEXT")?.mediaUrl;
            return (
              <button key={highlight.id} type="button" onClick={() => setActive({ highlight: index, story: 0 })} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5">
                <span className="rounded-full bg-gradient-to-tr from-[#FF3F6C] via-[#FF527B] to-[#FF905A] p-[2px]">
                  <span className="block h-[58px] w-[58px] overflow-hidden rounded-full border-2 border-white bg-[#282C3F]">
                    {cover ? (
                      <img src={cover} alt={highlight.title} className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-[16px] font-black text-white">{highlight.title.charAt(0).toUpperCase()}</span>
                    )}
                  </span>
                </span>
                <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">{highlight.title}</span>
              </button>
            );
          })}
        </div>
      </section>

      {active && group && story ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-0 sm:p-6" role="dialog" aria-modal="true" aria-label={`${group.title} highlight`}>
          <button type="button" aria-label="Close highlight" className="absolute inset-0 cursor-default" onClick={() => setActive(null)} />
          <div className="relative flex h-[100dvh] w-full max-w-[430px] flex-col overflow-hidden bg-[#14161F] sm:h-[85dvh] sm:rounded-[4px]">
            <div className="absolute inset-x-3 top-3 z-10 flex gap-1">
              {group.stories.map((item, index) => (
                <span key={item.id} className={`h-[3px] flex-1 rounded-full ${index <= active.story ? "bg-white" : "bg-white/30"}`} />
              ))}
            </div>
            <div className="relative z-10 flex items-center gap-2 px-4 pt-8 text-white">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-extrabold">{group.title}</p>
                <p className="text-[10px] text-white/60">Highlight · @{handle}</p>
              </div>
              <button type="button" onClick={() => setActive(null)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-black/40"><X size={17} /></button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center">
              {story.storyType === "TEXT" ? (
                <div className="flex h-full w-full items-center justify-center p-8 text-center" style={{ backgroundColor: story.backgroundColor || "#282C3F" }}>
                  <p className="whitespace-pre-wrap text-[22px] font-extrabold leading-snug text-white">{story.textContent}</p>
                </div>
              ) : story.mediaType === "IMAGE" ? (
                <img src={story.mediaUrl} alt={story.caption ?? group.title} className="max-h-full w-full object-contain" />
              ) : (
                <video src={story.mediaUrl} controls autoPlay playsInline className="max-h-full w-full object-contain" />
              )}
              <button type="button" aria-label="Previous story" onClick={() => move(active, -1)} className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white"><ChevronLeft size={19} /></button>
              <button type="button" aria-label="Next story" onClick={() => move(active, 1)} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white"><ChevronRight size={19} /></button>
            </div>
            {story.caption || story.product ? (
              <div className="relative z-10 bg-gradient-to-t from-black/80 to-transparent px-4 pb-5 pt-6 text-white">
                {story.product ? (
                  <Link href={`/products/${encodeURIComponent(story.product.slug)}`} className="mb-2 flex items-center gap-2 rounded-[4px] border border-white/15 bg-white/10 p-2">
                    <ShoppingBag size={15} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-bold">{story.product.nameEn}</span>
                    <span className="text-[9.5px] uppercase tracking-[.06em] text-white/80">View</span>
                  </Link>
                ) : null}
                {story.caption ? <p className="text-[12.5px] font-semibold">{story.caption}</p> : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
