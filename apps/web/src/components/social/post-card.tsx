"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Bookmark, Heart, MessageCircle, MoreHorizontal, Send, Volume2, VolumeX, X } from "lucide-react";
import { Avatar, ProductChips, compactNumber, timeAgo, type FeedPost, type PostComment } from "./social-ui";

type CommentThreadProps = { postId: string; open: boolean; onClose: () => void; onCountChange: (total: number) => void };

export function CommentThread({ postId, open, onClose, onCountChange }: CommentThreadProps) {
  const [comments, setComments] = useState<PostComment[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setComments(null);
    fetch(`/api/social/posts/${encodeURIComponent(postId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled) return;
        setComments(Array.isArray(data?.comments) ? data.comments : []);
      })
      .catch(() => !cancelled && setComments([]));
    return () => {
      cancelled = true;
    };
  }, [open, postId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const submit = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/social/posts/${encodeURIComponent(postId)}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (response.status === 401) {
        setNotice("Sign in to join the conversation.");
        return;
      }
      if (!response.ok) {
        setNotice("That comment could not be posted. Try a shorter, kinder one.");
        return;
      }
      const created = (await response.json()) as PostComment & { status?: string };
      setDraft("");
      if (created.status === "PENDING_REVIEW") {
        setNotice("Thanks! Your comment is queued for moderation and will appear once approved.");
      } else {
        setComments((current) => {
          const next = [created, ...(current ?? [])];
          onCountChange(next.length);
          return next;
        });
      }
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#E6325C]/55 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Comments">
      <button type="button" aria-label="Close comments" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="relative flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[4px] bg-white shadow-2xl sm:rounded-[4px]">
        <div className="flex items-center justify-between border-b border-[#F5F5F6] px-4 py-3">
          <p className="text-sm font-extrabold text-[#282C3F]">Comments</p>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-[#535766] hover:bg-[#F5F5F6]">
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {comments === null ? (
            <div className="space-y-3">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex gap-2.5">
                  <span className="h-8 w-8 animate-pulse rounded-full bg-[#F5F5F6]" />
                  <span className="h-3 w-2/3 animate-pulse self-center rounded bg-[#F5F5F6]" />
                </div>
              ))}
            </div>
          ) : comments.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#94969F]">No approved comments yet. Be the first to say something kind.</p>
          ) : (
            <ul className="space-y-3.5">
              {comments.map((comment) => (
                <li key={comment.id} className="flex gap-2.5">
                  <Avatar name={comment.user?.name ?? "ANAN"} size={32} />
                  <div className="min-w-0">
                    <p className="text-[12.5px] leading-5 text-[#282C3F]">
                      <span className="mr-1.5 font-extrabold text-[#282C3F]">{comment.user?.name ?? "ANAN member"}</span>
                      {comment.body}
                    </p>
                    <p className="mt-0.5 text-[10.5px] font-semibold text-[#94969F]">{timeAgo(comment.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {notice ? <p className="border-t border-[#F5F5F6] bg-[#FFF7F9] px-4 py-2 text-[11px] font-semibold text-[#535766]">{notice}</p> : null}

        <div className="flex items-center gap-2 border-t border-[#F5F5F6] px-3 py-2.5">
          <input
            value={draft}
            ref={inputRef}
            onChange={(event) => setDraft(event.target.value.slice(0, 500))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder="Add a comment…"
            aria-label="Add a comment"
            className="h-10 min-w-0 flex-1 rounded-full bg-[#F5F5F6] px-4 text-[13px] text-[#282C3F] outline-none ring-1 ring-[#F5F5F6] focus:ring-brand-300"
          />
          <button
            type="button"
            onClick={submit}
            disabled={!draft.trim() || busy}
            className="h-10 rounded-full bg-brand-600 px-4 text-[12px] font-extrabold text-white disabled:opacity-40"
          >
            {busy ? "Posting…" : "Post"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PostCard({ post, onChange }: { post: FeedPost; onChange: (id: string, patch: Partial<FeedPost>) => void }) {
  const [burst, setBurst] = useState(false);
  const [muted, setMuted] = useState(true);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [pending, setPending] = useState<"like" | "save" | "share" | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mediaRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewed = useRef(false);
  const lastTap = useRef(0);

  useEffect(() => {
    const element = mediaRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          void videoRef.current?.play().catch(() => undefined);
          if (!viewed.current && entry.intersectionRatio > 0.6) {
            viewed.current = true;
            fetch(`/api/social/posts/${encodeURIComponent(post.id)}/view`, { method: "POST" }).catch(() => undefined);
          }
        } else {
          videoRef.current?.pause();
        }
      },
      { threshold: [0.25, 0.6] },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [post.id]);

  const toggleLike = useCallback(async () => {
    if (pending) return;
    setPending("like");
    onChange(post.id, { likedByMe: !post.likedByMe, likeCount: post.likeCount + (post.likedByMe ? -1 : 1) });
    try {
      const response = await fetch(`/api/social/posts/${encodeURIComponent(post.id)}/like`, { method: "POST" });
      if (response.status === 401) {
        onChange(post.id, { likedByMe: post.likedByMe, likeCount: post.likeCount });
        setNotice("Sign in to like posts.");
        return;
      }
      if (!response.ok) throw new Error("like failed");
      const data = (await response.json()) as { liked: boolean; likeCount?: number };
      onChange(post.id, { likedByMe: data.liked, ...(typeof data.likeCount === "number" ? { likeCount: data.likeCount } : {}) });
    } catch {
      onChange(post.id, { likedByMe: post.likedByMe, likeCount: post.likeCount });
    } finally {
      setPending(null);
    }
  }, [onChange, pending, post.id, post.likeCount, post.likedByMe]);

  const doubleTapLike = () => {
    const now = Date.now();
    if (now - lastTap.current < 320) {
      lastTap.current = 0;
      if (!post.likedByMe) void toggleLike();
      setBurst(true);
      window.setTimeout(() => setBurst(false), 700);
      return;
    }
    lastTap.current = now;
  };

  const toggleSave = async () => {
    if (pending) return;
    setPending("save");
    onChange(post.id, { savedByMe: !post.savedByMe });
    try {
      const response = await fetch(`/api/social/posts/${encodeURIComponent(post.id)}/save`, { method: "POST" });
      if (response.status === 401) {
        onChange(post.id, { savedByMe: post.savedByMe });
        setNotice("Sign in to save posts.");
        return;
      }
      if (!response.ok) throw new Error("save failed");
      const data = (await response.json()) as { saved: boolean };
      onChange(post.id, { savedByMe: data.saved });
    } catch {
      onChange(post.id, { savedByMe: post.savedByMe });
    } finally {
      setPending(null);
    }
  };

  const share = async () => {
    const url = `${window.location.origin}/social/p/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ title: `${post.creator.displayName} on ANAN`, url });
      else await navigator.clipboard.writeText(url);
      setNotice("Link copied — share the discovery.");
    } catch {
      /* user dismissed the share sheet */
    }
    fetch(`/api/social/posts/${encodeURIComponent(post.id)}/share`, { method: "POST" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { shareCount?: number } | null) => {
        if (data && typeof data.shareCount === "number") onChange(post.id, { shareCount: data.shareCount });
      })
      .catch(() => undefined);
  };

  const caption = post.caption ?? "";
  const longCaption = caption.length > 140;

  return (
    <article className="overflow-hidden border-b border-[#F5F5F6] bg-white sm:mb-6 sm:rounded-[4px] sm:border sm:shadow-[0_10px_34px_-24px_rgba(37,18,68,.4)]">
      <header className="flex items-center gap-2.5 px-3 py-2.5 sm:px-4">
        <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="shrink-0 rounded-full bg-gradient-to-tr from-[#FF3F6C] via-[#FF527B] to-[#FF905A] p-[2px] transition hover:opacity-90">
          <span className="block rounded-full bg-white p-[1.5px]">
            <Avatar src={post.creator.avatarUrl} name={post.creator.displayName} size={34} />
          </span>
        </Link>
        <div className="min-w-0 flex-1 leading-tight">
          <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="flex items-center gap-1 text-[13px] font-extrabold text-[#282C3F]">
            <span className="truncate">{post.creator.displayName}</span>
            <BadgeCheck size={13} className="shrink-0 text-[#FF3F6C]" aria-label="Verified ANAN creator" />
          </Link>
          <span className="block truncate text-[11px] text-[#94969F]">@{post.creator.handle}</span>
        </div>
        <span className="shrink-0 text-[10.5px] font-semibold text-[#94969F]">{timeAgo(post.createdAt)}</span>
        <Link href={`/social/p/${post.id}`} aria-label="Open post" className="grid h-8 w-8 place-items-center rounded-full text-[#535766] hover:bg-[#F5F5F6]">
          <MoreHorizontal size={18} />
        </Link>
      </header>

      <div ref={mediaRef} className="relative bg-[#14161F]" onDoubleClick={doubleTapLike}>
        {post.mediaType === "IMAGE" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.mediaUrl}
            alt={post.caption ?? `Post by ${post.creator.displayName}`}
            className="aspect-[4/5] w-full object-cover sm:aspect-square"
            loading="lazy"
            onClick={doubleTapLike}
          />
        ) : (
          <>
            <video
              ref={videoRef}
              src={post.mediaUrl}
              className="aspect-[4/5] w-full object-contain sm:aspect-square"
              muted={muted}
              loop
              playsInline
              preload="metadata"
              onClick={() => {
                doubleTapLike();
                const video = videoRef.current;
                if (!video) return;
                if (video.paused) void video.play().catch(() => undefined);
                else video.pause();
              }}
            />
            <button
              type="button"
              onClick={() => setMuted((value) => !value)}
              aria-label={muted ? "Unmute video" : "Mute video"}
              className="absolute bottom-3 right-3 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white backdrop-blur"
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <Link href="/social/reels" className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[.12em] text-white backdrop-blur">
              Reel
            </Link>
          </>
        )}

        {burst ? (
          <span className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
            <Heart size={104} className="animate-[ping_600ms_ease-out_1] fill-white text-white drop-shadow-[0_6px_20px_rgba(0,0,0,.45)]" />
          </span>
        ) : null}
        {post.mediaType === "VIDEO" ? (
          <span className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] font-bold text-white backdrop-blur">
            {compactNumber(post.viewCount)} views
          </span>
        ) : null}
      </div>

      <div className="px-3 pb-3 pt-2 sm:px-4">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleLike}
            aria-pressed={post.likedByMe}
            aria-label={post.likedByMe ? "Unlike post" : "Like post"}
            className={`grid h-9 w-9 place-items-center rounded-full transition active:scale-90 ${post.likedByMe ? "text-[#FF3F6C]" : "text-[#282C3F] hover:text-[#FF3F6C]"}`}
          >
            <Heart size={23} className={post.likedByMe ? "fill-[#FF3F6C]" : ""} />
          </button>
          <button type="button" onClick={() => setCommentsOpen(true)} aria-label="Open comments" className="grid h-9 w-9 place-items-center rounded-full text-[#282C3F] hover:text-brand-700">
            <MessageCircle size={22} />
          </button>
          <button type="button" onClick={share} aria-label="Share post" className="grid h-9 w-9 place-items-center rounded-full text-[#282C3F] hover:text-brand-700">
            <Send size={21} />
          </button>
          <button
            type="button"
            onClick={toggleSave}
            aria-pressed={post.savedByMe}
            aria-label={post.savedByMe ? "Remove from saved" : "Save post"}
            className="ml-auto grid h-9 w-9 place-items-center rounded-full text-[#282C3F] hover:text-brand-700 active:scale-90"
          >
            <Bookmark size={22} className={post.savedByMe ? "fill-[#282C3F] text-[#282C3F]" : ""} />
          </button>
        </div>

        <p className="mt-1 text-[13px] font-extrabold text-[#282C3F]">
          {compactNumber(post.likeCount)} {post.likeCount === 1 ? "like" : "likes"}
        </p>

        {caption ? (
          <p className="mt-1 text-[13px] leading-[1.55] text-[#282C3F]">
            <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="mr-1.5 font-extrabold text-[#282C3F]">
              {post.creator.handle}
            </Link>
            <span className="whitespace-pre-line">{longCaption && !expanded ? `${caption.slice(0, 140)}…` : caption}</span>
            {longCaption ? (
              <button type="button" onClick={() => setExpanded((value) => !value)} className="ml-1 text-[12px] font-bold text-[#94969F]">
                {expanded ? "less" : "more"}
              </button>
            ) : null}
          </p>
        ) : null}

        {post.commentCount > 0 ? (
          <button type="button" onClick={() => setCommentsOpen(true)} className="mt-1.5 text-[12.5px] font-semibold text-[#94969F]">
            View all {compactNumber(post.commentCount)} comments
          </button>
        ) : (
          <button type="button" onClick={() => setCommentsOpen(true)} className="mt-1.5 text-[12.5px] font-semibold text-[#94969F]">
            Add the first comment
          </button>
        )}

        {post.products.length ? <div className="mt-2"><ProductChips products={post.products} /></div> : null}

        <button type="button" onClick={() => setCommentsOpen(true)} className="mt-2 text-left text-[12px] font-semibold text-[#94969F]">
          Add a comment…
        </button>
        {notice ? <p className="mt-1 text-[11px] font-semibold text-[#535766]">{notice}</p> : null}
      </div>

      <CommentThread
        postId={post.id}
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        onCountChange={(total) => onChange(post.id, { commentCount: total })}
      />
    </article>
  );
}
