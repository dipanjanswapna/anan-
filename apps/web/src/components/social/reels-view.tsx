"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, ChevronDown, ChevronUp, Heart, MessageCircle, Play, Send, Volume2, VolumeX } from "lucide-react";
import { CommentThread } from "./post-card";
import { Avatar, ProductChips, compactNumber, formatPaisa, type FeedPost } from "./social-ui";

type ReelsResponse = { items: FeedPost[]; nextCursor: string | null };

export function ReelsView() {
  const [reels, setReels] = useState<FeedPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const viewed = useRef<Set<string>>(new Set());

  const load = useCallback(async (nextCursor: string | null, replace: boolean) => {
    if (replace) setLoading(true);
    try {
      const query = new URLSearchParams({ limit: "6" });
      if (nextCursor) query.set("cursor", nextCursor);
      const response = await fetch(`/api/social/reels?${query.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("reels request failed");
      const data = (await response.json()) as ReelsResponse;
      setReels((current) => (replace ? data.items : [...current, ...data.items.filter((item) => !current.some((reel) => reel.id === item.id))]));
      setCursor(data.nextCursor);
      if (replace && data.items[0]) setActiveId(data.items[0].id);
    } catch {
      setError("Reels could not be loaded. Check that the ANAN API is running, then retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(null, true);
  }, [load]);

  const patchReel = useCallback((id: string, patch: Partial<FeedPost>) => {
    setReels((current) => current.map((reel) => (reel.id === id ? { ...reel, ...patch } : reel)));
  }, []);

  const activeIndex = reels.findIndex((reel) => reel.id === activeId);
  const activeReel = activeIndex >= 0 ? reels[activeIndex] : undefined;

  const goTo = (index: number) => {
    const target = reels[index];
    if (!target) return;
    document.getElementById(`reel-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        goTo(Math.min(reels.length - 1, activeIndex + 1));
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        goTo(Math.max(0, activeIndex - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIndex, reels]);

  return (
    <div className="relative bg-[#282C3F]">
      <div
        ref={scroller}
        className="no-scrollbar mx-auto h-[calc(100dvh-var(--social-header-h)-var(--social-bottom-nav-h))] max-w-[520px] snap-y snap-mandatory overflow-y-auto overscroll-y-contain"
      >
        {loading ? (
          <div className="grid h-full place-items-center">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-white/70">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/25 border-t-white" aria-hidden /> Loading reels
            </span>
          </div>
        ) : error ? (
          <div className="grid h-full place-items-center px-6 text-center">
            <div>
              <p className="text-sm font-extrabold text-white">Reels unavailable</p>
              <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-5 text-white/60">{error}</p>
              <button type="button" onClick={() => void load(null, true)} className="mt-4 rounded-[4px] bg-brand-500 px-4 py-2 text-xs font-bold text-white">
                Try again
              </button>
            </div>
          </div>
        ) : reels.length === 0 ? (
          <div className="grid h-full place-items-center px-6 text-center">
            <div>
              <p className="text-sm font-extrabold text-white">No reels published yet</p>
              <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-5 text-white/60">
                Creator videos appear here once they pass the ANAN review queue.
              </p>
              <Link href="/social/creator" className="mt-4 inline-flex rounded-[4px] bg-brand-500 px-4 py-2 text-xs font-bold text-white">
                Upload a reel
              </Link>
            </div>
          </div>
        ) : (
          reels.map((reel, index) => (
            <ReelSlide
              key={reel.id}
              reel={reel}
              index={index}
              muted={muted}
              onMutedChange={setMuted}
              onActive={(id) => {
                setActiveId(id);
                if (!viewed.current.has(id)) {
                  viewed.current.add(id);
                  fetch(`/api/social/posts/${encodeURIComponent(id)}/view`, { method: "POST" }).catch(() => undefined);
                }
              }}
              onChange={patchReel}
              onComments={() => setCommentsFor(reel.id)}
              onNearEnd={() => {
                if (index === reels.length - 1 && cursor) void load(cursor, false);
              }}
            />
          ))
        )}
      </div>

      {activeReel ? (
        <div className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 flex-col gap-2 md:flex">
          <button type="button" onClick={() => goTo(activeIndex - 1)} disabled={activeIndex <= 0} aria-label="Previous reel" className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white backdrop-blur disabled:opacity-30">
            <ChevronUp size={18} />
          </button>
          <button type="button" onClick={() => goTo(activeIndex + 1)} disabled={activeIndex >= reels.length - 1} aria-label="Next reel" className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white backdrop-blur disabled:opacity-30">
            <ChevronDown size={18} />
          </button>
        </div>
      ) : null}

      {commentsFor ? (
        <CommentThread
          postId={commentsFor}
          open
          onClose={() => setCommentsFor(null)}
          onCountChange={(total) => patchReel(commentsFor, { commentCount: total })}
        />
      ) : null}
    </div>
  );
}

function ReelSlide({
  reel,
  index,
  muted,
  onMutedChange,
  onActive,
  onChange,
  onComments,
  onNearEnd,
}: {
  reel: FeedPost;
  index: number;
  muted: boolean;
  onMutedChange: (value: boolean) => void;
  onActive: (id: string) => void;
  onChange: (id: string, patch: Partial<FeedPost>) => void;
  onComments: () => void;
  onNearEnd: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const slideRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [burst, setBurst] = useState(false);
  const [pending, setPending] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const lastTap = useRef(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const element = slideRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const video = videoRef.current;
        if (entry.intersectionRatio > 0.6) {
          onActive(reel.id);
          if (video) {
            void video.play().catch(() => undefined);
            setIsPaused(false);
          }
        } else {
          video?.pause();
          setIsPaused(true);
        }
        if (entry.intersectionRatio > 0.9) onNearEnd();
      },
      { threshold: [0.3, 0.6, 0.95] },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [onActive, onNearEnd, reel.id]);

  const toggleLike = async (force?: boolean) => {
    if (pending) return;
    const nextLiked = force ?? !reel.likedByMe;
    setPending(true);
    onChange(reel.id, { likedByMe: nextLiked, likeCount: reel.likeCount + (nextLiked === reel.likedByMe ? 0 : nextLiked ? 1 : -1) });
    try {
      const response = await fetch(`/api/social/posts/${encodeURIComponent(reel.id)}/like`, { method: "POST" });
      if (response.status === 401) {
        onChange(reel.id, { likedByMe: reel.likedByMe, likeCount: reel.likeCount });
        setNotice("Sign in to like reels.");
        return;
      }
      if (!response.ok) throw new Error("like failed");
      const data = (await response.json()) as { liked: boolean; likeCount?: number };
      onChange(reel.id, { likedByMe: data.liked, ...(typeof data.likeCount === "number" ? { likeCount: data.likeCount } : {}) });
    } catch {
      onChange(reel.id, { likedByMe: reel.likedByMe, likeCount: reel.likeCount });
    } finally {
      setPending(false);
    }
  };

  const toggleSave = async () => {
    onChange(reel.id, { savedByMe: !reel.savedByMe });
    try {
      const response = await fetch(`/api/social/posts/${encodeURIComponent(reel.id)}/save`, { method: "POST" });
      if (response.status === 401) {
        onChange(reel.id, { savedByMe: reel.savedByMe });
        setNotice("Sign in to save reels.");
        return;
      }
      if (!response.ok) throw new Error("save failed");
      const data = (await response.json()) as { saved: boolean };
      onChange(reel.id, { savedByMe: data.saved });
    } catch {
      onChange(reel.id, { savedByMe: reel.savedByMe });
    }
  };

  const share = async () => {
    const url = `${window.location.origin}/social/p/${reel.id}`;
    try {
      if (navigator.share) await navigator.share({ title: `${reel.creator.displayName} on ANAN Reels`, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      /* dismissed */
    }
    fetch(`/api/social/posts/${encodeURIComponent(reel.id)}/share`, { method: "POST" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { shareCount?: number } | null) => {
        if (data && typeof data.shareCount === "number") onChange(reel.id, { shareCount: data.shareCount });
      })
      .catch(() => undefined);
  };

  const tapMedia = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      if (!reel.likedByMe) void toggleLike(true);
      setBurst(true);
      window.setTimeout(() => setBurst(false), 650);
      return;
    }
    lastTap.current = now;
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
      setIsPaused(false);
    } else {
      video.pause();
      setIsPaused(true);
    }
  };

  return (
    <section
      ref={slideRef}
      id={`reel-${reel.id}`}
      aria-label={`Reel ${index + 1} by ${reel.creator.displayName}`}
      className="relative h-full w-full snap-start overflow-hidden bg-black"
    >
      <video
        ref={videoRef}
        src={reel.mediaUrl}
        loop
        muted={muted}
        playsInline
        preload={index < 2 ? "auto" : "metadata"}
        onTimeUpdate={(event) => {
          const video = event.currentTarget;
          if (video.duration > 0) setProgress((video.currentTime / video.duration) * 100);
        }}
        onClick={tapMedia}
        className="h-full w-full object-contain"
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/60 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

      <div className="absolute inset-x-3 top-3 flex items-center justify-between">
        <span className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[.16em] text-white backdrop-blur">Reels</span>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onMutedChange(!muted)} aria-label={muted ? "Unmute" : "Mute"} className="grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white backdrop-blur">
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>

      {isPaused ? (
        <span className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-black/45 text-white backdrop-blur">
            <Play size={26} className="ml-0.5" />
          </span>
        </span>
      ) : null}
      {burst ? (
        <span className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
          <Heart size={110} className="animate-[ping_600ms_ease-out_1] fill-[#FF3F6C] text-[#FF3F6C] drop-shadow-[0_8px_30px_rgba(0,0,0,.5)]" />
        </span>
      ) : null}

      <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-3 pb-5">
        <div className="min-w-0 flex-1 text-white">
          <div className="flex items-center gap-2.5">
            <Link href={`/social/creators/${encodeURIComponent(reel.creator.handle)}`} className="flex items-center gap-2">
              <Avatar src={reel.creator.avatarUrl} name={reel.creator.displayName} size={36} ring />
              <span className="text-[13px] font-extrabold">{reel.creator.handle}</span>
            </Link>
            <Link href={`/social/creators/${encodeURIComponent(reel.creator.handle)}`} className="rounded-md border border-white/70 px-2 py-0.5 text-[10.5px] font-bold text-white">
              Follow
            </Link>
          </div>
          {reel.caption ? (
            <p className="mt-2 max-w-[78%] text-[12.5px] leading-[1.5] text-white/95">
              <span className="whitespace-pre-line">{expanded ? reel.caption : reel.caption.slice(0, 110)}{reel.caption.length > 110 && !expanded ? "…" : ""}</span>
              {reel.caption.length > 110 ? (
                <button type="button" onClick={() => setExpanded((value) => !value)} className="ml-1 text-[11px] font-bold text-white/70">
                  {expanded ? "less" : "more"}
                </button>
              ) : null}
            </p>
          ) : null}
          {reel.products.length ? (
            <div className="mt-2 max-w-[80%]">
              <ProductChips products={reel.products} />
            </div>
          ) : null}
          {notice ? <p className="mt-2 text-[10.5px] font-semibold text-[#FF905A]">{notice}</p> : null}
          <p className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-white/70">
            <Play size={11} aria-hidden /> {compactNumber(reel.viewCount)} plays · {compactNumber(reel.shareCount)} shares
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-center gap-3.5 pb-1 text-white">
          <button type="button" onClick={() => void toggleLike()} aria-pressed={reel.likedByMe} aria-label={reel.likedByMe ? "Unlike reel" : "Like reel"} className="flex flex-col items-center gap-1 active:scale-90">
            <Heart size={27} className={reel.likedByMe ? "fill-[#FF3F6C] text-[#FF3F6C]" : ""} />
            <span className="text-[10.5px] font-bold">{compactNumber(reel.likeCount)}</span>
          </button>
          <button type="button" onClick={onComments} aria-label="Comments" className="flex flex-col items-center gap-1 active:scale-90">
            <MessageCircle size={26} />
            <span className="text-[10.5px] font-bold">{compactNumber(reel.commentCount)}</span>
          </button>
          <button type="button" onClick={share} aria-label="Share reel" className="flex flex-col items-center gap-1 active:scale-90">
            <Send size={25} />
            <span className="text-[10.5px] font-bold">{compactNumber(reel.shareCount)}</span>
          </button>
          <button type="button" onClick={toggleSave} aria-pressed={reel.savedByMe} aria-label={reel.savedByMe ? "Remove from saved" : "Save reel"} className="flex flex-col items-center gap-1 active:scale-90">
            <Bookmark size={25} className={reel.savedByMe ? "fill-white" : ""} />
          </button>
          {reel.products[0] ? (
            <Link href={`/products/${encodeURIComponent(reel.products[0].product.slug)}`} className="flex flex-col items-center gap-1" aria-label={`Shop ${reel.products[0].product.nameEn}`}>
              <span className="grid h-9 w-9 place-items-center rounded-[4px] bg-white/90 text-[10px] font-black text-[#282C3F]">৳</span>
              <span className="max-w-[64px] truncate text-[9.5px] font-bold">{formatPaisa(reel.products[0].product.pricePaisa)}</span>
            </Link>
          ) : null}
          {isPaused ? (
            <button type="button" onClick={tapMedia} aria-label="Play reel" className="grid h-9 w-9 place-items-center rounded-full bg-white/15">
              <Play size={16} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
        <div className="h-full bg-white transition-[width] duration-200" style={{ width: `${progress}%` }} />
      </div>
    </section>
  );
}
