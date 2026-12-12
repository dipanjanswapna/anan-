"use client";

import Link from "next/link";
import { useState } from "react";
import { BadgeCheck, Flag, ShoppingBag } from "lucide-react";
import { PostCard } from "./post-card";
import { Avatar, formatPaisa, type FeedPost } from "./social-ui";

type DetailPost = FeedPost & { creator: FeedPost["creator"] & { bio?: string | null } };

export function PostDetailView({ post: initialPost }: { post: DetailPost }) {
  const [post, setPost] = useState<DetailPost>(initialPost);
  const [reason, setReason] = useState("SPAM");
  const [reporting, setReporting] = useState(false);
  const [reportState, setReportState] = useState<string | null>(null);

  async function report() {
    setReporting(true);
    setReportState(null);
    try {
      const response = await fetch(`/api/social/posts/${encodeURIComponent(post.id)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        setReportState("Sign in to report this post.");
        return;
      }
      setReportState(response.ok ? "Report sent to the ANAN moderation team." : (data.message ?? "Could not send the report."));
    } finally {
      setReporting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1000px] px-3 py-3 sm:px-5 sm:py-6">
      <div className="mb-3 flex items-center justify-between">
        <Link href="/social" className="text-[11.5px] font-bold text-brand-700">← Back to feed</Link>
        <Link href="/social/reels" className="text-[11.5px] font-bold text-[#535766]">Watch reels</Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <PostCard post={post} onChange={(_, patch) => setPost((current) => ({ ...current, ...patch }))} />
        </div>

        <aside className="space-y-4">
          <div className="rounded-[4px] border border-[#F5F5F6] bg-white p-4">
            <div className="flex items-center gap-3">
              <Avatar src={post.creator.avatarUrl} name={post.creator.displayName} size={52} />
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[13.5px] font-extrabold text-[#282C3F]">
                  <span className="truncate">{post.creator.displayName}</span>
                  {post.creator.verified ? <BadgeCheck size={14} className="shrink-0 text-brand-600" aria-label="Verified creator" /> : null}
                </p>
                <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="text-[11.5px] font-semibold text-brand-700">
                  @{post.creator.handle}
                </Link>
              </div>
            </div>
            {post.creator.bio ? <p className="mt-3 text-[12px] leading-5 text-[#535766]">{post.creator.bio}</p> : null}
            <Link
              href={`/social/creators/${encodeURIComponent(post.creator.handle)}`}
              className="mt-3 flex h-9 items-center justify-center rounded-[4px] bg-[#F5F5F6] text-[11.5px] font-extrabold text-brand-700"
            >
              View creator profile
            </Link>
          </div>

          {post.products.length ? (
            <div className="rounded-[4px] border border-[#F5F5F6] bg-white p-4">
              <p className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">
                <ShoppingBag size={13} aria-hidden /> Shop this post
              </p>
              <ul className="mt-3 space-y-2">
                {post.products.map(({ product }) => (
                  <li key={product.id}>
                    <Link href={`/products/${encodeURIComponent(product.slug)}?social=${encodeURIComponent(post.id)}&product=${encodeURIComponent(product.id)}`} onClick={() => fetch(`/api/social/posts/${encodeURIComponent(post.id)}/products/${encodeURIComponent(product.id)}/click`, { method: "POST" }).catch(() => undefined)} className="flex items-center justify-between gap-2 rounded-[4px] px-2 py-2 hover:bg-[#FFF7F9]">
                      <span className="min-w-0 truncate text-[12px] font-semibold text-[#282C3F]">{product.nameEn}</span>
                      <span className="shrink-0 text-[11.5px] font-extrabold text-brand-700">{formatPaisa(product.pricePaisa)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[10px] leading-4 text-[#94969F]">Sold by ANAN-approved sellers. Payment and delivery options are confirmed at checkout.</p>
            </div>
          ) : null}

          <div className="rounded-[4px] border border-[#F5F5F6] bg-white p-4">
            <p className="text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Post details</p>
            <dl className="mt-2 divide-y divide-[#F5F5F6] text-[11.5px]">
              <div className="flex items-center justify-between py-2"><dt className="text-[#94969F]">Published</dt><dd className="font-semibold text-[#535766]">{new Date(post.createdAt).toLocaleDateString("en-BD", { day: "numeric", month: "short", year: "numeric" })}</dd></div>
              <div className="flex items-center justify-between py-2"><dt className="text-[#94969F]">Plays</dt><dd className="font-semibold text-[#535766]">{post.viewCount}</dd></div>
              <div className="flex items-center justify-between py-2"><dt className="text-[#94969F]">Shares</dt><dd className="font-semibold text-[#535766]">{post.shareCount}</dd></div>
              <div className="flex items-center justify-between py-2"><dt className="text-[#94969F]">Moderation</dt><dd className="font-semibold text-emerald-700">Approved</dd></div>
            </dl>
          </div>

          <details className="rounded-[4px] border border-[#F5F5F6] bg-white p-4">
            <summary className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-extrabold text-[#535766]">
              <Flag size={13} aria-hidden /> Report this post
            </summary>
            <div className="mt-3 space-y-2">
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                aria-label="Report reason"
                className="h-9 w-full rounded-[4px] border border-[#F5F5F6] bg-[#FFF7F9] px-2 text-[11.5px] font-semibold text-[#535766]"
              >
                <option value="SPAM">Spam</option>
                <option value="HARASSMENT">Harassment</option>
                <option value="HATE">Hate</option>
                <option value="VIOLENCE">Violence</option>
                <option value="SEXUAL_CONTENT">Sexual content</option>
                <option value="MISINFORMATION">Misinformation</option>
                <option value="COPYRIGHT">Copyright</option>
                <option value="OTHER">Other</option>
              </select>
              <button
                type="button"
                onClick={() => void report()}
                disabled={reporting}
                className="h-9 w-full rounded-[4px] bg-[#F5F5F6] text-[11px] font-extrabold text-[#E6325C] disabled:opacity-50"
              >
                {reporting ? "Sending…" : "Send report"}
              </button>
              {reportState ? <p role="status" className="text-[10.5px] leading-4 text-[#94969F]">{reportState}</p> : null}
            </div>
          </details>
        </aside>
      </div>
    </div>
  );
}
