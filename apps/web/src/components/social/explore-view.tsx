"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Clapperboard, Flame, Hash, Heart, MessageCircle, Play } from "lucide-react";
import { Avatar, compactNumber, postMedia, type FeedPost } from "./social-ui";

export function ExploreView() {
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [tags, setTags] = useState<Array<{ id: string; tag: string; postCount: number }>>([]);

  useEffect(() => {
    fetch("/api/social/hashtags/trending?limit=12", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((data) => setTags(Array.isArray(data) ? data : []))
      .catch(() => setTags([]));
  }, []);

  useEffect(() => {
    fetch("/api/social/explore?limit=30", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("explore failed"))))
      .then((data: { items?: FeedPost[] }) => setPosts(data.items ?? []))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  const creators = Array.from(new Map(posts.map((post) => [post.creator.handle, post])).values()).slice(0, 10);
  const topReel = posts.find((post) => post.mediaType === "VIDEO");

  return (
          <div className="mx-auto w-full max-w-[1080px] px-3 py-4 sm:px-5 sm:py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[.18em] text-brand-600">
            <Flame size={13} aria-hidden /> Trending on ANAN
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-[-.8px] text-[#282C3F] sm:text-[28px]">Explore</h1>
          <p className="mt-1 text-[12px] leading-5 text-[#94969F]">Ranked by real likes, comments, saves and plays from the last 30 days.</p>
        </div>
        <Link href="/social/reels" className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F6] px-3.5 py-2 text-[11.5px] font-extrabold text-brand-700">
          <Clapperboard size={15} aria-hidden /> Watch reels
        </Link>
      </header>

      {creators.length ? (
        <div className="soft-scrollbar mt-4 flex gap-4 overflow-x-auto border-y border-[#F5F5F6] py-3 sm:rounded-[4px] sm:border sm:bg-white sm:px-4">
          {creators.map((post) => (
            <Link key={post.creator.handle} href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="flex w-[62px] shrink-0 flex-col items-center gap-1.5">
              <span className="rounded-full bg-gradient-to-tr from-[#FF3F6C] via-[#FF527B] to-[#FF905A] p-[2px]">
                <span className="block rounded-full bg-white p-[2px]">
                  <Avatar src={post.creator.avatarUrl} name={post.creator.displayName} size={50} />
                </span>
              </span>
              <span className="w-full truncate text-center text-[10px] font-semibold text-[#535766]">{post.creator.handle}</span>
            </Link>
          ))}
        </div>
      ) : null}

      {tags.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tags.map((tag) => <Link key={tag.id} href={`/social/search?q=${encodeURIComponent(`#${tag.tag}`)}`} className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F6] px-2.5 py-1 text-[10.5px] font-extrabold text-[#535766]"><Hash size={10} /> {tag.tag} <span className="text-[#94969F]">{tag.postCount}</span></Link>)}
        </div>
      ) : null}

      {topReel ? (
        <Link href={`/social/p/${topReel.id}`} className="group mt-4 flex items-center gap-3 overflow-hidden rounded-[4px] border border-[#F5F5F6] bg-white p-2.5">
          <div className="relative h-[64px] w-[64px] shrink-0 overflow-hidden rounded-[4px] bg-[#14161F]">
            <video src={postMedia(topReel)[0]?.mediaUrl ?? topReel.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
            <span className="absolute bottom-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white"><Play size={10} /></span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-brand-600">Most watched reel</p>
            <p className="mt-0.5 truncate text-[12.5px] font-extrabold text-[#282C3F]">{topReel.creator.displayName} · @{topReel.creator.handle}</p>
            <p className="mt-0.5 truncate text-[11px] text-[#94969F]">{compactNumber(topReel.viewCount)} plays · {compactNumber(topReel.likeCount)} likes</p>
          </div>
          <span className="shrink-0 rounded-full bg-[#F5F5F6] px-3 py-1.5 text-[10.5px] font-extrabold text-brand-700 group-hover:bg-[#FFE1E9]">Watch</span>
        </Link>
      ) : null}

      {loading ? (
        <div className="mt-4 grid grid-cols-3 gap-1 sm:gap-2 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 9 }).map((_, index) => (
            <div key={index} className="aspect-square animate-pulse rounded-sm bg-[#F5F5F6] sm:rounded-[4px]" />
          ))}
        </div>
      ) : error ? (
        <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
          <p className="text-sm font-extrabold text-[#282C3F]">Explore could not be loaded</p>
          <p className="mt-1.5 text-[12px] text-[#94969F]">Check that the ANAN API is running, then refresh.</p>
        </div>
      ) : posts.length === 0 ? (
        <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
          <p className="text-sm font-extrabold text-[#282C3F]">No trending posts yet</p>
          <p className="mt-1.5 text-[12px] text-[#94969F]">Published creator posts from the last 30 days show up here.</p>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-1 sm:gap-2 md:grid-cols-4 xl:grid-cols-5">
          {posts.map((post) => (
            <Link key={post.id} href={`/social/p/${post.id}`} className="group relative aspect-square overflow-hidden rounded-sm bg-[#14161F] sm:rounded-[4px]">
              {post.mediaType === "IMAGE" ? (
                <img src={postMedia(post)[0]?.mediaUrl ?? post.mediaUrl} alt={post.caption ?? `Post by ${post.creator.displayName}`} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
              ) : (
                <>
                  <video src={postMedia(post)[0]?.mediaUrl ?? post.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-black/55 text-white"><Clapperboard size={11} /></span>
                </>
              )}
              {/* Always visible on touch screens; hover-revealed on mouse devices. */}
              <div className="absolute inset-0 flex flex-col justify-end gap-1 bg-gradient-to-t from-black/70 via-black/10 to-black/0 p-2 transition sm:bg-gradient-to-t sm:from-black/65 sm:via-black/0 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100">
                <span className="flex items-center gap-2 text-[10.5px] font-extrabold text-white">
                  <Heart size={13} className="fill-white" /> {compactNumber(post.likeCount)}
                  <MessageCircle size={13} className="ml-1" /> {compactNumber(post.commentCount)}
                </span>
                <span className="truncate text-[10px] font-semibold text-white/85">@{post.creator.handle}</span>
              </div>
              {post.mediaType === "VIDEO" ? (
                <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  <Play size={9} /> {compactNumber(post.viewCount)}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
