"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, LoaderCircle, RefreshCw, Star } from "lucide-react";
import { formatDate } from "@/lib/format";

export type ReviewSummary = { average: number; total: number; distribution: { rating: number; count: number }[] };
export type ProductReviewItem = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  createdAt: string;
  verifiedPurchaseAt: string;
  author: string;
  verified: boolean;
  reply?: { body: string; createdAt: string } | null;
};

type EligibilityPayload = {
  summary: ReviewSummary;
  eligible: boolean;
  reason: "SIGN_IN" | "NOT_PURCHASED" | "ALREADY_REVIEWED" | "ELIGIBLE";
  review: { rating: number; title: string | null; body: string | null } | null;
};

type ListPayload = {
  summary: ReviewSummary;
  total: number;
  skip: number;
  take: number;
  reviews: ProductReviewItem[];
};

function Stars({ rating, size = 14 }: { rating: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          aria-hidden
          className={star <= Math.round(rating) ? "fill-[#FF905A] text-[#B33E00]" : "fill-transparent text-[#D4D5D9]"}
        />
      ))}
    </span>
  );
}

const PAGE_SIZE = 20;

export function ProductReviews({
  productId,
  initialSummary,
  initialReviews,
}: {
  productId: string;
  initialSummary: ReviewSummary;
  initialReviews: ProductReviewItem[];
}) {
  const [summary, setSummary] = useState<ReviewSummary>(initialSummary);
  const [reviews, setReviews] = useState<ProductReviewItem[]>(initialReviews);
  const [total, setTotal] = useState<number>(initialSummary.total);
  const [skip, setSkip] = useState<number>(initialReviews.length);
  const [hasMore, setHasMore] = useState<boolean>(initialReviews.length < initialSummary.total);
  const [sort, setSort] = useState<"newest" | "highest" | "lowest">("newest");
  const [eligibility, setEligibility] = useState<EligibilityPayload | null>(null);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [listError, setListError] = useState("");
  const mounted = useRef(true);

  const fetchList = useCallback(
    async (nextSkip: number, nextSort: typeof sort, append: boolean, signal?: AbortSignal) => {
      const url = `/api/products/${productId}/reviews?take=${PAGE_SIZE}&skip=${nextSkip}&sort=${nextSort}`;
      const response = await fetch(url, { cache: "no-store", signal });
      if (!response.ok) throw new Error("Could not load reviews.");
      const data = (await response.json()) as ListPayload;
      if (!mounted.current) return;
      setSummary(data.summary);
      setTotal(data.total);
      if (append) {
        setReviews((current) => {
          const seen = new Set(current.map((r) => r.id));
          const merged = [...current];
          for (const r of data.reviews) if (!seen.has(r.id)) merged.push(r);
          return merged;
        });
      } else {
        setReviews(data.reviews);
      }
      const newSkip = nextSkip + data.reviews.length;
      setSkip(newSkip);
      setHasMore(newSkip < data.total);
      setListError("");
    },
    [productId],
  );

  // initial dynamic load (replaces SSR list with sorted page) + eligibility
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    setLoading(true);
    void fetchList(0, sort, false, controller.signal).catch((reason) => {
      if (controller.signal.aborted) return;
      setListError(reason instanceof Error ? reason.message : "Could not load reviews.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    void fetch(`/api/products/${productId}/reviews/eligibility`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: EligibilityPayload | null) => {
        if (mounted.current) setEligibility(payload);
      })
      .catch(() => {
        if (mounted.current) setEligibility(null);
      });
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, [productId]);

  const firstSort = useRef(true);
  // re-sort (skip the initial mount, handled above)
  useEffect(() => {
    if (firstSort.current) {
      firstSort.current = false;
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void fetchList(0, sort, false, controller.signal).catch((reason) => {
      if (controller.signal.aborted) return;
      setListError(reason instanceof Error ? reason.message : "Could not load reviews.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [sort]);

  // auto-refresh every 30s (live) while tab visible
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetchList(0, sort, false).catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(id);
  }, [fetchList, sort]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      await fetchList(skip, sort, true);
    } catch (reason) {
      setListError(reason instanceof Error ? reason.message : "Could not load more reviews.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/products/${productId}/reviews`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating, title: title.trim() || undefined, body: body.trim() || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Could not publish your review.");
      setSummary(data.summary as ReviewSummary);
      setReviews((current) => [data.review as ProductReviewItem, ...current]);
      setTotal((current) => current + 1);
      setSkip((current) => current + 1);
      setEligibility((current) => (current ? { ...current, eligible: false, reason: "ALREADY_REVIEWED", summary: data.summary } : current));
      setTitle("");
      setBody("");
      setMessage("Your verified review is live. Thank you for helping other shoppers.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not publish your review.");
    } finally {
      setBusy(false);
    }
  }

  const distributionMax = Math.max(1, ...summary.distribution.map((row) => row.count));

  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div>
        <div className="rounded-[4px] border border-[#EAEAEC] p-4 text-center">
          <p className="text-[40px] font-extrabold leading-none text-[#282C3F]">{summary.total ? summary.average.toFixed(1) : "—"}</p>
          <div className="mt-2 flex justify-center"><Stars rating={summary.average} size={16} /></div>
          <p className="mt-1.5 text-[11.5px] text-[#5F636E]">
            {summary.total ? `${summary.total} verified rating${summary.total === 1 ? "" : "s"}` : "No ratings yet"}
          </p>
          <div className="mt-3 grid gap-1.5">
            {summary.distribution.map((row) => (
              <div key={row.rating} className="flex items-center gap-2 text-[10.5px] text-[#535766]">
                <span className="w-3 text-right font-bold">{row.rating}</span>
                <Star size={10} className="fill-[#FF905A] text-[#B33E00]" aria-hidden />
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F5F5F6]">
                  <span className="block h-full rounded-full bg-[#03A685]" style={{ width: `${Math.round((row.count / distributionMax) * 100)}%` }} />
                </span>
                <span className="w-6 text-right text-[#5F636E]">{row.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3 rounded-[4px] border border-[#EAEAEC] p-4">
          <p className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">Write a review</p>
          {!eligibility ? (
            <p className="mt-2 text-[11.5px] leading-5 text-[#5F636E]">Checking your purchase…</p>
          ) : eligibility.eligible ? (
            <form onSubmit={submit} className="mt-2 grid gap-2.5">
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Your rating">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={rating === value}
                    aria-label={`${value} star${value === 1 ? "" : "s"}`}
                    onClick={() => setRating(value)}
                    className="grid h-8 w-8 place-items-center rounded-[4px] border border-[#EAEAEC]"
                  >
                    <Star size={16} className={value <= rating ? "fill-[#FF905A] text-[#B33E00]" : "text-[#D4D5D9]"} aria-hidden />
                  </button>
                ))}
              </div>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="Headline (optional)" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs outline-none focus:border-brand-400" />
              <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={3} maxLength={2000} placeholder="How is the fit, fabric and finish?" className="w-full resize-y rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs outline-none focus:border-brand-400" />
              {error && <p role="alert" className="text-[11px] text-rose-700">{error}</p>}
              {message && <p role="status" className="text-[11px] text-emerald-700">{message}</p>}
              <button disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-3 py-2.5 text-[11px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50">
                {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Post review
              </button>
            </form>
          ) : (
            <p className="mt-2 text-[11.5px] leading-5 text-[#535766]">
              {eligibility.reason === "SIGN_IN" && <>Only customers whose order has been delivered can review this product. <Link href="/login?next=/products" className="font-bold text-brand-700 underline">Sign in</Link> to check your order.</>}
              {eligibility.reason === "NOT_PURCHASED" && "Reviews are open only to customers with a delivered order of this product. ANAN never invents ratings."}
              {eligibility.reason === "ALREADY_REVIEWED" && "You have already reviewed this product — thank you. Each buyer can review a product once."}
            </p>
          )}
        </div>
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">
            {total ? `${total} verified review${total === 1 ? "" : "s"}` : "No reviews yet"}
          </p>
          <div className="flex items-center gap-2">
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as typeof sort)}
              className="rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[11px] text-[#535766] outline-none"
              aria-label="Sort reviews"
            >
              <option value="newest">Newest first</option>
              <option value="highest">Highest rated</option>
              <option value="lowest">Lowest rated</option>
            </select>
            <button
              type="button"
              onClick={() => void fetchList(0, sort, false).catch((reason) => setListError(reason instanceof Error ? reason.message : "Could not refresh reviews."))}
              className="grid h-7 w-7 place-items-center rounded-[4px] border border-[#EAEAEC] text-[#535766] hover:text-[#282C3F]"
              aria-label="Refresh reviews"
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        {listError && (
          <div className="mb-3 rounded-[4px] border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
            {listError}{" "}
            <button type="button" onClick={() => void fetchList(0, sort, false).catch(() => undefined)} className="font-bold underline">Retry</button>
          </div>
        )}

        {loading ? (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-10 text-center">
            <LoaderCircle size={18} className="mx-auto animate-spin text-[#5F636E]" />
            <p className="mt-2 text-[11.5px] text-[#5F636E]">Loading reviews…</p>
          </div>
        ) : reviews.length ? (
          <ul className="grid gap-3">
            {reviews.map((review) => (
              <li key={review.id} className="rounded-[4px] border border-[#EAEAEC] p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Stars rating={review.rating} />
                  <span className="text-[12px] font-bold text-[#282C3F]">{review.title || "Verified purchase review"}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.05em] text-emerald-700">
                    <BadgeCheck size={11} aria-hidden /> Verified buyer
                  </span>
                </div>
                {review.body && <p className="mt-2 whitespace-pre-line text-[12.5px] leading-6 text-[#535766]">{review.body}</p>}
                {review.reply && (
                  <div className="mt-3 rounded-[4px] border-l-2 border-[#FF3F6C] bg-[#FFF5F8] p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#C21847]">Seller reply</p>
                    <p className="mt-1 whitespace-pre-line text-[12px] leading-5 text-[#535766]">{review.reply.body}</p>
                    <p className="mt-1 text-[10px] text-[#5F636E]">{formatDate(review.reply.createdAt)}</p>
                  </div>
                )}
                <p className="mt-2 text-[10.5px] text-[#5F636E]">
                  {review.author} · delivered {formatDate(review.verifiedPurchaseAt)} · reviewed {formatDate(review.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-10 text-center">
            <p className="text-[13px] font-bold text-[#282C3F]">No reviews yet</p>
            <p className="mx-auto mt-1.5 max-w-md text-[11.5px] leading-5 text-[#5F636E]">
              This product has not been reviewed yet. Only buyers with a delivered order can post the first review, and ANAN
              never publishes invented ratings.
            </p>
          </div>
        )}

        {hasMore && !loading && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-[11px] font-bold text-[#535766] disabled:opacity-50"
            >
              {loadingMore ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : null} Load more reviews
            </button>
          </div>
        )}

        {message && <p role="status" className="mt-3 rounded-[4px] bg-emerald-50 p-3 text-[11.5px] text-emerald-700">{message}</p>}
      </div>
    </div>
  );
}