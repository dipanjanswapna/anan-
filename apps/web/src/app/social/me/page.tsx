"use client";

import Link from "next/link";
import { confirmAction } from "@/components/confirm-dialog";
import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  Bookmark,
  Camera,
  Check,
  Clapperboard,
  Eye,
  Grid3X3,
  Loader2,
  MapPin,
  PencilLine,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";
import { Avatar, compactNumber, formatPaisa } from "@/components/social/social-ui";
import { StoryArchivePanel } from "@/components/social/story-archive";

type Profile = {
  id: string;
  handle: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  verified?: boolean;
  followers?: number;
  postsCount?: number;
  createdAt?: string;
  store?: { storeName: string; storeSlug: string; status: string } | null;
} | null;

type MediaItem = { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; altText?: string | null; sortOrder: number };
type Post = {
  id: string;
  caption?: string | null;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  status: string;
  contentType?: string;
  audience?: string;
  createdAt: string;
  archivedAt?: string | null;
  deletedAt?: string | null;
  moderationNotes?: string | null;
  media?: MediaItem[];
  products?: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }>;
};

type Analytics = {
  audience: { followers: number; newFollowers30d: number };
  content: { publishedPosts: number; pendingPosts: number; rejectedPosts: number; totalViews: number; totalShares: number };
  engagement: { likes30d: number; comments30d: number; interactions30d: number; productClicks?: number };
  commerce?: { productClicks30d: number };
} | null;

type Tab = "PUBLISHED" | "DRAFT" | "ARCHIVED";

const tabs: { id: Tab; label: string; icon: typeof Grid3X3 }[] = [
  { id: "PUBLISHED", label: "Posts", icon: Grid3X3 },
  { id: "DRAFT", label: "Drafts", icon: PencilLine },
  { id: "ARCHIVED", label: "Archive", icon: Bookmark },
];

const statusLabel: Record<string, string> = {
  PUBLISHED: "Live",
  DRAFT: "Draft",
  PENDING_REVIEW: "In review",
  REJECTED: "Needs changes",
  HIDDEN: "Hidden",
};

const thumbOf = (post: Post) => post.media?.[0]?.mediaUrl ?? post.mediaUrl;

export default function SocialProfilePage() {
  const [profile, setProfile] = useState<Profile>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [analytics, setAnalytics] = useState<Analytics>(null);
  const [authState, setAuthState] = useState<"checking" | "signed-out" | "ready">("checking");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("PUBLISHED");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [appealPostId, setAppealPostId] = useState("");
  const [appealText, setAppealText] = useState("");

  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [coverUrl, setCoverUrl] = useState("");

  const applyProfile = useCallback((value: Profile) => {
    setProfile(value);
    if (value) {
      setHandle(value.handle);
      setDisplayName(value.displayName);
      setBio(value.bio ?? "");
      setAvatarUrl(value.avatarUrl ?? "");
      setCoverUrl(value.coverUrl ?? "");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/social/me/profile", { cache: "no-store" });
        if (response.status === 401) {
          if (!cancelled) setAuthState("signed-out");
          return;
        }
        if (!response.ok) throw new Error("profile");
        const value = (await response.json()) as Profile;
        if (cancelled) return;
        applyProfile(value);
        setAuthState("ready");
        const [list, insight] = await Promise.all([
          fetch("/api/social/me/posts", { cache: "no-store" }),
          fetch("/api/social/me/analytics", { cache: "no-store" }),
        ]);
        if (list.ok) setPosts((await list.json()) as Post[]);
        if (insight.ok) setAnalytics((await insight.json()) as Analytics);
      } catch {
        if (!cancelled) setAuthState("signed-out");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyProfile]);

  async function reload() {
    const [list, insight] = await Promise.all([
      fetch("/api/social/me/posts", { cache: "no-store" }),
      fetch("/api/social/me/analytics", { cache: "no-store" }),
    ]);
    if (list.ok) setPosts((await list.json()) as Post[]);
    if (insight.ok) setAnalytics((await insight.json()) as Analytics);
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/social/me/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        handle,
        displayName,
        bio: bio || undefined,
        avatarUrl: avatarUrl || undefined,
        coverUrl: coverUrl || undefined,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      applyProfile({ ...(data as NonNullable<Profile>), verified: Boolean((data as { verifiedAt?: string })?.verifiedAt) });
      setEditing(false);
      setMessage("Profile updated.");
    } else {
      setMessage(data?.message ?? "Could not save your profile.");
    }
    setBusy(false);
  }

  async function submitPost(id: string) {
    setBusy(true);
    const response = await fetch(`/api/social/me/posts/${encodeURIComponent(id)}`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Sent for moderation." : data?.message ?? "Could not submit this post.");
    if (response.ok) await reload();
    setBusy(false);
  }

  async function deletePost(id: string) {
    if (!(await confirmAction({ title: "Delete this post?", message: "This cannot be undone.", confirmLabel: "Delete post", danger: true }))) return;
    setBusy(true);
    const response = await fetch(`/api/social/me/posts/${encodeURIComponent(id)}/delete`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Post deleted." : data?.message ?? "Could not delete this post.");
    if (response.ok) await reload();
    setBusy(false);
  }

  async function submitAppeal(postId: string) {
    if (!appealText.trim()) { setMessage("Explain why this decision should be reviewed."); return; }
    setBusy(true);
    const response = await fetch("/api/social/appeals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetType: "POST", targetId: postId, message: appealText.trim() }),
    });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Appeal sent. A moderator will review the decision; the outcome will appear in your notifications." : data?.message ?? "Could not send the appeal.");
    if (response.ok) { setAppealPostId(""); setAppealText(""); }
    setBusy(false);
  }

  const visible = posts.filter((post) => {
    if (post.deletedAt) return false;
    if (tab === "ARCHIVED") return Boolean(post.archivedAt);
    if (post.archivedAt) return false;
    if (tab === "PUBLISHED") return post.status === "PUBLISHED";
    // Hidden posts stay visible to their creator here, with the moderation
    // reason and an appeal path, instead of silently vanishing.
    return post.status === "DRAFT" || post.status === "PENDING_REVIEW" || post.status === "REJECTED" || post.status === "HIDDEN";
  });

  const clicks = analytics?.commerce?.productClicks30d ?? analytics?.engagement.productClicks ?? 0;

  if (authState === "checking" || loading) {
    return (
      <SocialShell>
        <div className="mx-auto grid w-full max-w-md place-items-center px-4 py-24 text-center">
          <Loader2 size={22} className="animate-spin text-brand-600" aria-hidden />
          <p className="mt-3 text-[12px] font-semibold text-[#5F636E]">Opening your profile…</p>
        </div>
      </SocialShell>
    );
  }

  if (authState === "signed-out" || !profile) {
    return (
      <SocialShell>
        <section className="mx-auto mt-10 w-full max-w-md rounded-[8px] border border-[#EAEAEC] bg-white p-7 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FFF0F4] text-brand-600">
            <UserRound size={22} aria-hidden />
          </span>
          <h1 className="mt-3 text-lg font-extrabold text-[#282C3F]">Your creator profile</h1>
          <p className="mt-1.5 text-[12.5px] leading-5 text-[#5F636E]">
            Every ANAN account is a creator — sign in and your profile, handle and shop links are created automatically.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/login?next=/social/me" className="rounded-[4px] bg-brand-600 px-4 py-2.5 text-[12px] font-extrabold text-white">
              Sign in
            </Link>
            <Link href="/social" className="rounded-[4px] border border-[#D4D5D9] px-4 py-2.5 text-[12px] font-bold text-[#535766]">
              Browse Social
            </Link>
          </div>
        </section>
      </SocialShell>
    );
  }

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-[960px] px-0 pb-10 sm:px-5 sm:pt-5">
        <section className="overflow-hidden rounded-none border-[#EAEAEC] bg-white sm:rounded-[10px] sm:border">
          <div className="relative h-28 bg-gradient-to-tr from-[#FF3F6C] via-[#FF527B] to-[#FF905A] sm:h-36">
            {profile.coverUrl ? <img src={profile.coverUrl} alt="" className="h-full w-full object-cover" /> : null}
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="absolute right-3 top-3 inline-flex min-h-[34px] items-center gap-1.5 rounded-[4px] bg-black/35 px-2.5 py-1.5 text-[10.5px] font-extrabold text-white backdrop-blur"
            >
              <Camera size={12} aria-hidden /> Cover
            </button>
          </div>

          <div className="relative px-4 pb-4 sm:px-6 sm:pb-5">
            <div className="-mt-11 flex items-end justify-between gap-3 sm:-mt-12">
              <span className="rounded-full border-[3px] border-white bg-white">
                <Avatar src={profile.avatarUrl} name={profile.displayName} size={86} />
              </span>
              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <Link
                  href="/social/create"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-3.5 py-2 text-[11.5px] font-extrabold text-white"
                >
                  <Plus size={14} aria-hidden /> Create
                </Link>
                <button
                  type="button"
                  onClick={() => setEditing((value) => !value)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-3.5 py-2 text-[11.5px] font-extrabold text-[#535766]"
                >
                  <PencilLine size={13} aria-hidden /> Edit profile
                </button>
                <Link
                  href={`/social/creators/${encodeURIComponent(profile.handle)}`}
                  className="hidden min-h-[38px] items-center rounded-[4px] border border-[#D4D5D9] px-3.5 py-2 text-[11.5px] font-extrabold text-[#535766] sm:inline-flex"
                >
                  View public
                </Link>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5">
              <h1 className="text-[20px] font-extrabold tracking-[-.4px] text-[#282C3F]">{profile.displayName}</h1>
              {profile.verified ? <BadgeCheck size={17} className="text-brand-600" aria-label="Verified creator" /> : null}
            </div>
            <p className="text-[12px] font-bold text-brand-700">@{profile.handle}</p>
            {profile.bio ? <p className="mt-2 max-w-2xl whitespace-pre-line text-[12.5px] leading-5 text-[#535766]">{profile.bio}</p> : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-[#5F636E]">
              {profile.store ? (
                <Link href={`/stores/${profile.store.storeSlug}`} className="inline-flex items-center gap-1 text-brand-700">
                  <ShoppingBag size={12} aria-hidden /> {profile.store.storeName}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <ShoppingBag size={12} aria-hidden /> Shoppable creator
                </span>
              )}
              {profile.createdAt ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} aria-hidden /> Joined {new Date(profile.createdAt).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}
                </span>
              ) : null}
            </div>

            <dl className="mt-4 grid grid-cols-4 gap-1.5 border-t border-[#F5F5F6] pt-3">
              {[
                { label: "Posts", value: profile.postsCount ?? 0 },
                { label: "Followers", value: profile.followers ?? 0 },
                { label: "Views", value: analytics?.content.totalViews ?? 0 },
                { label: "Shop clicks", value: clicks },
              ].map((item) => (
                <div key={item.label} className="text-center sm:text-left">
                  <dt className="text-[9.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">{item.label}</dt>
                  <dd className="text-[15px] font-extrabold text-[#282C3F]">{compactNumber(item.value)}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-3 flex flex-wrap gap-1.5">
              <Link href="/social/saved" className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-3 py-1.5 text-[11px] font-bold text-[#535766]">
                <Bookmark size={12} aria-hidden /> Saved
              </Link>
              <Link href="/social/blocked-creators" className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-3 py-1.5 text-[11px] font-bold text-[#535766]">
                <ShieldCheck size={12} aria-hidden /> Blocked
              </Link>
              <Link href="/social/notifications" className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[4px] bg-[#F5F5F6] px-3 py-1.5 text-[11px] font-bold text-[#535766]">
                <Users size={12} aria-hidden /> Activity
              </Link>
              {analytics?.content.pendingPosts ? (
                <span className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[4px] bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800">
                  {analytics.content.pendingPosts} in review
                </span>
              ) : null}
            </div>
          </div>
        </section>

        {message ? (
          <p role="status" className="mx-3 mt-3 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px] font-semibold text-brand-700 sm:mx-0">
            {message}
          </p>
        ) : null}

        {editing ? (
          <section className="mx-3 mt-3 rounded-[8px] border border-[#EAEAEC] bg-white p-4 sm:mx-0">
            <h2 className="text-[13px] font-extrabold text-[#282C3F]">Edit profile</h2>
            <p className="mt-0.5 text-[11px] text-[#5F636E]">Your handle is your public shop address. Everyone can browse it; only you can edit it.</p>
            <form onSubmit={saveProfile} className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-extrabold text-[#535766]">
                Handle
                <input
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[a-z0-9][a-z0-9_]+"
                  value={handle}
                  onChange={(event) => setHandle(event.target.value.toLowerCase())}
                  className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-normal"
                />
              </label>
              <label className="block text-[11px] font-extrabold text-[#535766]">
                Display name
                <input
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-normal"
                />
              </label>
              <label className="block text-[11px] font-extrabold text-[#535766] sm:col-span-2">
                Bio
                <textarea
                  maxLength={500}
                  rows={3}
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder="Tell shoppers what you style, review or recommend."
                  className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-normal"
                />
              </label>
              <label className="block text-[11px] font-extrabold text-[#535766]">
                Avatar URL
                <input value={avatarUrl} onChange={(event) => setAvatarUrl(event.target.value)} placeholder="https://…" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-normal" />
              </label>
              <label className="block text-[11px] font-extrabold text-[#535766]">
                Cover URL
                <input value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="https://…" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-normal" />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <button disabled={busy} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2 text-[12px] font-extrabold text-white disabled:opacity-50">
                  {busy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />} Save profile
                </button>
                <button type="button" onClick={() => setEditing(false)} className="rounded-[4px] border border-[#D4D5D9] px-4 py-2 text-[12px] font-bold text-[#535766]">
                  Cancel
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="mt-4">
          <div className="flex items-center gap-1 border-b border-[#EAEAEC] px-3 sm:px-0">
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-[44px] items-center gap-1.5 px-3 text-[11px] font-extrabold uppercase tracking-[.1em] transition ${
                    active ? "text-brand-700" : "text-[#5F636E] hover:text-[#535766]"
                  }`}
                >
                  <item.icon size={14} aria-hidden /> {item.label}
                  {active ? <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-brand-600" /> : null}
                </button>
              );
            })}
          </div>

          {visible.length === 0 ? (
            <div className="mx-3 mt-4 rounded-[6px] border border-dashed border-[#D4D5D9] bg-white px-4 py-14 text-center sm:mx-0">
              <Clapperboard size={26} className="mx-auto text-[#5F636E]" aria-hidden />
              <p className="mt-3 text-[13px] font-extrabold text-[#282C3F]">
                {tab === "PUBLISHED" ? "Nothing live yet" : tab === "DRAFT" ? "No drafts waiting" : "Archive is empty"}
              </p>
              <p className="mt-1 text-[11.5px] text-[#5F636E]">
                {tab === "PUBLISHED" ? "Your published posts and reels appear here." : tab === "DRAFT" ? "Drafts and posts in review show up here." : "Archived posts keep their media but leave the feed."}
              </p>
              {tab === "PUBLISHED" ? (
                <Link href="/social/create" className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2 text-[11.5px] font-extrabold text-white">
                  <Plus size={13} aria-hidden /> Create your first post
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-2 px-3 sm:grid-cols-3 sm:px-0">
              {visible.map((post) => (
                <article key={post.id} className="overflow-hidden rounded-[6px] border border-[#EAEAEC] bg-white">
                  <Link href={`/social/p/${post.id}`} className="block aspect-square bg-[#F5F5F6]">
                    {post.mediaType === "IMAGE" ? (
                      <img src={thumbOf(post)} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <video src={thumbOf(post)} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                    )}
                  </Link>
                  <div className="p-2">
                    <div className="flex items-center justify-between gap-1">
                      <span className={`rounded-[3px] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[.06em] ${
                        post.status === "PUBLISHED"
                          ? "bg-emerald-50 text-emerald-700"
                          : post.status === "REJECTED"
                            ? "bg-red-50 text-red-700"
                            : "bg-[#FFF0F4] text-brand-700"
                      }`}>
                        {statusLabel[post.status] ?? post.status}
                      </span>
                      <span className="text-[9.5px] font-semibold text-[#5F636E]">{new Date(post.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11.5px] font-semibold text-[#282C3F]">{post.caption || `${post.mediaType === "VIDEO" ? "Reel" : "Photo"} post`}</p>
                    {post.products?.length ? (
                      <p className="mt-1 truncate text-[10px] font-bold text-brand-700">
                        {post.products[0].product.nameEn} · {formatPaisa(post.products[0].product.pricePaisa)}
                      </p>
                    ) : (
                      <p className="mt-1 text-[10px] font-semibold text-[#5F636E]">No product tagged</p>
                    )}
                    {(post.status === "HIDDEN" || post.status === "REJECTED") && post.moderationNotes ? (
                      <p className="mt-1 rounded-[3px] bg-red-50 px-1.5 py-1 text-[10px] font-semibold leading-4 text-red-700">Moderation: {post.moderationNotes}</p>
                    ) : null}
                    {post.status === "HIDDEN" || post.status === "REJECTED" ? (
                      appealPostId === post.id ? (
                        <div className="mt-2 space-y-1.5">
                          <textarea value={appealText} onChange={(event) => setAppealText(event.target.value)} rows={3} placeholder="Why should this decision be reviewed?" className="w-full rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-[11px]" />
                          <div className="flex gap-1.5">
                            <button type="button" disabled={busy || !appealText.trim()} onClick={() => void submitAppeal(post.id)} className="inline-flex min-h-[30px] items-center rounded-[4px] bg-brand-600 px-2.5 py-1 text-[10px] font-extrabold text-white disabled:opacity-50">Send appeal</button>
                            <button type="button" disabled={busy} onClick={() => { setAppealPostId(""); setAppealText(""); }} className="inline-flex min-h-[30px] items-center rounded-[4px] border border-[#EAEAEC] px-2.5 py-1 text-[10px] font-bold text-[#5F636E]">Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" disabled={busy} onClick={() => setAppealPostId(post.id)} className="mt-2 inline-flex min-h-[30px] items-center rounded-[4px] border border-[#EAEAEC] px-2.5 py-1 text-[10px] font-extrabold text-brand-700 disabled:opacity-50">Appeal decision</button>
                      )
                    ) : null}
                    {post.status === "DRAFT" || post.status === "REJECTED" ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void submitPost(post.id)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-[4px] bg-brand-600 px-2.5 py-1 text-[10px] font-extrabold text-white disabled:opacity-50"
                        >
                          <Send size={10} aria-hidden /> Submit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void deletePost(post.id)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2.5 py-1 text-[10px] font-bold text-[#5F636E] disabled:opacity-50"
                        >
                          <Trash2 size={10} aria-hidden /> Delete
                        </button>
                      </div>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="mt-5 px-3 sm:px-0">
          <StoryArchivePanel />
        </section>

        <section className="mx-3 mt-5 rounded-[8px] border border-[#EAEAEC] bg-white p-4 sm:mx-0">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#282C3F]">
            <Eye size={14} className="text-brand-600" aria-hidden /> Last 30 days
          </h2>
          {analytics ? (
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "New followers", value: analytics.audience.newFollowers30d },
                { label: "Likes", value: analytics.engagement.likes30d },
                { label: "Comments", value: analytics.engagement.comments30d },
                { label: "Interactions", value: analytics.engagement.interactions30d },
              ].map((item) => (
                <div key={item.label} className="rounded-[4px] bg-[#FAFBFC] p-2.5">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-[.1em] text-[#5F636E]">{item.label}</p>
                  <p className="mt-0.5 text-[16px] font-extrabold text-[#282C3F]">{compactNumber(item.value)}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[11.5px] text-[#5F636E]">Publish your first post to unlock creator analytics.</p>
          )}
          <p className="mt-2 text-[10px] leading-4 text-[#5F636E]">
            Views count plays and can include reloads; they are not unique reach. Product clicks are recorded when a shopper taps a tag.
          </p>
        </section>
      </div>
    </SocialShell>
  );
}
