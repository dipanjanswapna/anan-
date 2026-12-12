"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, LoaderCircle, Star } from "lucide-react";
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
};

type EligibilityPayload = {
  summary: ReviewSummary;
  eligible: boolean;
  reason: "SIGN_IN" | "NOT_PURCHASED" | "ALREADY_REVIEWED" | "ELIGIBLE";
  review: { rating: number; title: string | null; body: string | null } | null;
};

function Stars({ rating, size = 14 }: { rating: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          aria-hidden
          className={star <= Math.round(rating) ? "fill-[#FF905A] text-[#FF905A]" : "fill-transparent text-[#D4D5D9]"}
        />
      ))}
    </span>
  );
}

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
  const [eligibility, setEligibility] = useState<EligibilityPayload | null>(null);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    void fetch(`/api/products/${productId}/reviews/eligibility`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: EligibilityPayload | null) => setEligibility(payload))
      .catch(() => setEligibility(null));
  }, [productId]);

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
          <p className="mt-1.5 text-[11.5px] text-[#94969F]">
            {summary.total ? `${summary.total} verified rating${summary.total === 1 ? "" : "s"}` : "No ratings yet"}
          </p>
          <div className="mt-3 grid gap-1.5">
            {summary.distribution.map((row) => (
              <div key={row.rating} className="flex items-center gap-2 text-[10.5px] text-[#535766]">
                <span className="w-3 text-right font-bold">{row.rating}</span>
                <Star size={10} className="fill-[#FF905A] text-[#FF905A]" aria-hidden />
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F5F5F6]">
                  <span className="block h-full rounded-full bg-[#03A685]" style={{ width: `${Math.round((row.count / distributionMax) * 100)}%` }} />
                </span>
                <span className="w-6 text-right text-[#94969F]">{row.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3 rounded-[4px] border border-[#EAEAEC] p-4">
          <p className="text-[11px] font-bold uppercase tracking-[.08em] text-[#282C3F]">Write a review</p>
          {!eligibility ? (
            <p className="mt-2 text-[11.5px] leading-5 text-[#94969F]">Checking your purchase…</p>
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
                    <Star size={16} className={value <= rating ? "fill-[#FF905A] text-[#FF905A]" : "text-[#D4D5D9]"} aria-hidden />
                  </button>
                ))}
              </div>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="Headline (optional)" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs outline-none focus:border-brand-400" />
              <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={3} maxLength={2000} placeholder="How is the fit, fabric and finish?" className="w-full resize-y rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs outline-none focus:border-brand-400" />
              {error && <p role="alert" className="text-[11px] text-rose-700">{error}</p>}
              {message && <p role="status" className="text-[11px] text-emerald-700">{message}</p>}
              <button disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#FF3F6C] px-3 py-2.5 text-[11px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50">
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
        {reviews.length ? (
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
                <p className="mt-2 text-[10.5px] text-[#94969F]">
                  {review.author} · delivered {formatDate(review.verifiedPurchaseAt)} · reviewed {formatDate(review.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-[4px] border border-dashed border-[#D4D5D9] px-5 py-10 text-center">
            <p className="text-[13px] font-bold text-[#282C3F]">No reviews yet</p>
            <p className="mx-auto mt-1.5 max-w-md text-[11.5px] leading-5 text-[#94969F]">
              This product has not been reviewed yet. Only buyers with a delivered order can post the first review, and ANAN
              never publishes invented ratings.
            </p>
          </div>
        )}
        {message && <p role="status" className="mt-3 rounded-[4px] bg-emerald-50 p-3 text-[11.5px] text-emerald-700">{message}</p>}
      </div>
    </div>
  );
}
