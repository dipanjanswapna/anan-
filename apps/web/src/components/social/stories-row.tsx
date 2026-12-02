"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, PlusCircle, ShoppingBag, X } from "lucide-react";
import { Avatar, timeAgo } from "./social-ui";
import { formatTaka } from "@/lib/format";

type Story = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  caption: string | null;
  storyType?: "MEDIA" | "TEXT";
  textContent?: string | null;
  backgroundColor?: string | null;
  createdAt: string;
  expiresAt: string;
  product?: {
    id: string; nameEn: string; slug: string; pricePaisa: string; compareAtPricePaisa: string | null;
    stockOnHand: number; seller: { storeName: string; storeSlug: string };
  } | null;
  _count?: { views: number; reactions?: number };
};
type Group = {
  creator: { handle: string; displayName: string; avatarUrl: string | null; verified?: boolean };
  stories: Story[];
};

export function StoriesRow() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [active, setActive] = useState<{ group: number; story: number } | null>(null);
  const [reaction, setReaction] = useState("");
  const [reactionBusy, setReactionBusy] = useState(false);

  useEffect(() => {
    fetch("/api/social/stories", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { creators?: Group[] } | null) => setGroups(data?.creators ?? []))
      .catch(() => setGroups([]));
  }, []);

  const current = active ? groups[active.group]?.stories[active.story] : null;
  const currentGroup = active ? groups[active.group] : null;

  useEffect(() => {
    if (!current) return;
    setReaction("");
    fetch(`/api/social/stories/${encodeURIComponent(current.id)}/view`, { method: "POST" }).catch(() => undefined);
  }, [current]);

  async function react(emoji: string) {
    if (!current) return;
    setReactionBusy(true);
    try {
      const response = await fetch(`/api/social/stories/${encodeURIComponent(current.id)}/react`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ emoji }),
      });
      if (response.ok) setReaction(emoji);
      else setReaction("Sign in to react");
    } finally {
      setReactionBusy(false);
    }
  }

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
      if (event.key === "ArrowRight") setActive((value) => value ? { ...value, story: value.story + 1 } : value);
      if (event.key === "ArrowLeft") setActive((value) => value ? { ...value, story: Math.max(0, value.story - 1) } : value);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);

  const move = (direction: 1 | -1) => {
    if (!active) return;
    const group = groups[active.group];
    if (!group) return;
    const nextStory = active.story + direction;
    if (nextStory >= 0 && nextStory < group.stories.length) {
      setActive({ ...active, story: nextStory });
      return;
    }
    const nextGroup = active.group + direction;
    if (nextGroup >= 0 && nextGroup < groups.length) setActive({ group: nextGroup, story: 0 });
    else setActive(null);
  };

  return (
    <>
      <section aria-label="Stories" className="border-b border-[#F5F5F6] bg-white px-3 py-3 sm:mb-5 sm:rounded-[4px] sm:border sm:px-4">
        <div className="soft-scrollbar flex gap-4 overflow-x-auto pb-1">
          <Link href="/social/creator#story" className="flex w-[64px] shrink-0 flex-col items-center gap-1.5">
            <span className="relative grid h-[58px] w-[58px] place-items-center rounded-full border border-dashed border-[#D4D5D9] bg-[#FFF7F9] text-brand-600">
              <PlusCircle size={22} />
              <span className="absolute -bottom-1 rounded-full bg-brand-600 px-1.5 text-[8px] font-black uppercase text-white">Add</span>
            </span>
            <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">Your story</span>
          </Link>
          {groups.map((group, groupIndex) => (
            <button key={group.creator.handle} type="button" onClick={() => setActive({ group: groupIndex, story: 0 })}
              className="flex w-[64px] shrink-0 flex-col items-center gap-1.5 text-left">
              <span className="rounded-full bg-gradient-to-tr from-[#FF3F6C] via-[#FF527B] to-[#FF905A] p-[2px]">
                <span className="block rounded-full bg-white p-[2px]">
                  <Avatar src={group.creator.avatarUrl} name={group.creator.displayName} size={52} />
                </span>
              </span>
              <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">{group.creator.handle}</span>
            </button>
          ))}
          {groups.length === 0 ? (
            <Link href="/social/explore" className="flex w-[64px] shrink-0 flex-col items-center gap-1.5">
              <span className="grid h-[58px] w-[58px] place-items-center rounded-full bg-[#F5F5F6] text-[10px] font-bold text-[#94969F]">24h</span>
              <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">Explore</span>
            </Link>
          ) : null}
        </div>
      </section>

      {active && current && currentGroup ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-0 sm:p-6" role="dialog" aria-modal="true" aria-label="Story viewer">
          <button type="button" aria-label="Close story" className="absolute inset-0 cursor-default" onClick={() => setActive(null)} />
          <div className="relative flex h-[100dvh] w-full max-w-[430px] flex-col overflow-hidden bg-[#14161F] sm:h-[85dvh] sm:rounded-[4px]">
            <div className="absolute inset-x-3 top-3 z-10 flex gap-1">
              {currentGroup.stories.map((story, index) => (
                <span key={story.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                  <span className={`block h-full bg-white transition-all ${index < active.story ? "w-full" : index === active.story ? "w-1/2" : "w-0"}`} />
                </span>
              ))}
            </div>
            <div className="relative z-10 flex items-center gap-2.5 px-4 pt-8 text-white">
              <Avatar src={currentGroup.creator.avatarUrl} name={currentGroup.creator.displayName} size={34} />
              <div className="min-w-0 flex-1">
                <Link href={`/social/creators/${encodeURIComponent(currentGroup.creator.handle)}`} className="block truncate text-[12.5px] font-extrabold">{currentGroup.creator.displayName}</Link>
                <p className="text-[10px] text-white/70">{timeAgo(current.createdAt)} · 24h</p>
              </div>
              <button type="button" onClick={() => setActive(null)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-black/40"><X size={17} /></button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center">
              {current.storyType === "TEXT" ? (
                <div className="flex h-full w-full items-center justify-center p-8 text-center" style={{ backgroundColor: current.backgroundColor || "#282C3F" }}>
                  <p className="whitespace-pre-wrap text-[22px] font-extrabold leading-snug text-white">{current.textContent}</p>
                </div>
              ) : current.mediaType === "IMAGE" ? (
                <img src={current.mediaUrl} alt={current.caption ?? "Story"} className="max-h-full w-full object-contain" />
              ) : (
                <video src={current.mediaUrl} controls autoPlay playsInline className="max-h-full w-full object-contain" />
              )}
              <button type="button" aria-label="Previous story" onClick={() => move(-1)} className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white"><ChevronLeft size={19} /></button>
              <button type="button" aria-label="Next story" onClick={() => move(1)} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white"><ChevronRight size={19} /></button>
            </div>
            <div className="relative z-10 bg-gradient-to-t from-black/80 via-black/50 to-transparent px-4 pb-4 pt-6 text-white">
              {current.product ? (
                <Link href={`/products/${encodeURIComponent(current.product.slug)}`} className="mb-2.5 flex items-center gap-2.5 rounded-[4px] border border-white/15 bg-white/10 p-2 backdrop-blur-sm transition hover:bg-white/15">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] bg-white/15"><ShoppingBag size={16} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-bold">{current.product.nameEn}</span>
                    <span className="mt-0.5 block text-[10px] text-white/70">
                      {formatTaka(current.product.pricePaisa)} · {current.product.seller.storeName}
                      {current.product.stockOnHand < 1 ? " · Out of stock" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-[9.5px] font-bold uppercase tracking-[.06em] text-white/85">View</span>
                </Link>
              ) : null}
              {current.caption ? <p className="text-[12.5px] font-semibold">{current.caption}</p> : null}
              <div className="mt-2 flex items-center gap-1.5">
                {["❤️", "😍", "🔥", "👏", "😮", "😂"].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={reactionBusy}
                    onClick={() => void react(emoji)}
                    aria-label={`React with ${emoji}`}
                    className={`grid h-8 w-8 place-items-center rounded-full border text-[15px] transition ${reaction === emoji ? "border-white bg-white/25" : "border-white/20 bg-black/20 hover:bg-white/15"}`}
                  >
                    {emoji}
                  </button>
                ))}
                {reaction && !["❤️", "😍", "🔥", "👏", "😮", "😂"].includes(reaction) ? (
                  <span className="text-[10px] text-white/80">{reaction}</span>
                ) : null}
                <span className="ml-auto text-[10px] text-white/60">{(current._count?.views ?? 0)} views</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
