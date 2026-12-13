"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Star } from "lucide-react";
import { toast } from "@/components/toast";

type Review = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: "PUBLISHED" | "HIDDEN";
  createdAt: string;
  verifiedPurchaseAt: string;
  adminNote: string | null;
  user: { name: string | null; phone: string | null };
  product: { id: string; nameEn: string; slug: string; productCode: string; seller?: { id: string; storeName: string; storeSlug: string } | null };
  storeReply?: { body: string; createdAt: string } | null;
};

const filters = ["ALL", "PUBLISHED", "HIDDEN"] as const;

function label(v: string) {
  return v.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AdminReviews() {
  const [items, setItems] = useState<Review[]>([]);
  const [filter, setFilter] = useState<(typeof filters)[number]>("ALL");
  const [search, setSearch] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(next: (typeof filters)[number] = filter) {
    const query = next === "ALL" ? "" : `?status=${next}`;
    const response = await fetch(`/api/admin/reviews${query}`, { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/admin/login");
      return;
    }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Unable to load reviews.");
    setItems(payload.reviews || []);
  }

  useEffect(() => {
    void load()
      .catch((e) => setError(e instanceof Error ? e.message : "Unable to load reviews."))
      .finally(() => setLoading(false));
  }, []);

  async function moderate(review: Review, action: "HIDE" | "PUBLISH") {
    setBusy(review.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/reviews/${encodeURIComponent(review.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, note: notes[review.id] || review.adminNote || undefined }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Unable to update review.");
      toast(payload.message || "Review updated.");
      await load(filter);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update review.");
    } finally {
      setBusy("");
    }
  }

  const visible = items.filter((item) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      item.product.nameEn.toLowerCase().includes(q) ||
      (item.user.name || "").toLowerCase().includes(q) ||
      (item.body || "").toLowerCase().includes(q) ||
      (item.title || "").toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">ANAN Admin Console</p>
          <h1 className="mt-1.5 flex items-center gap-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] text-[#282C3F]">
            <ShieldCheck size={22} /> Review moderation
          </h1>
          <p className="mt-1 text-sm text-[#535766]">
            Hide or republish verified buyer reviews. Every decision is audited. Ratings cannot be edited or invented.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void load(filter)
              .catch((e) => setError(e instanceof Error ? e.message : "Refresh failed."))
              .finally(() => setLoading(false));
          }}
          className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      <div className="mt-6 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => {
              setFilter(f);
              setLoading(true);
              void load(f)
                .catch((e) => setError(e instanceof Error ? e.message : "Filter failed."))
                .finally(() => setLoading(false));
            }}
            className={`rounded-full px-3 py-2 text-xs font-bold ${filter === f ? "bg-brand-600 text-white" : "border border-[#EAEAEC] bg-white text-[#535766]"}`}
          >
            {label(f)}
          </button>
        ))}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product, buyer or text"
          className="ml-auto w-full max-w-xs rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs outline-none focus:border-brand-400 sm:w-64"
        />
      </div>

      {error && <p role="alert" className="mt-4 rounded-[4px] bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {loading ? (
        <p className="py-20 text-center text-sm text-[#535766]">Loading reviews…</p>
      ) : !visible.length ? (
        <div className="mt-7 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">
          No reviews in this view.
        </div>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {visible.map((review) => (
            <article key={review.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] text-[#94969F]">Review · {review.id}</p>
                  <h2 className="mt-1 font-extrabold text-[#282C3F]">{review.product.nameEn}</h2>
                  {review.product.seller && (
                    <p className="text-[11px] text-[#94969F]">{review.product.seller.storeName}</p>
                  )}
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${review.status === "PUBLISHED" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                  {label(review.status)}
                </span>
              </div>

              <div className="mt-3 flex items-center gap-2 text-xs text-[#535766]">
                <span className="inline-flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} size={12} className={s <= review.rating ? "fill-[#FF905A] text-[#FF905A]" : "text-[#D4D5D9]"} />
                  ))}
                </span>
                <span className="font-bold">{review.user.name || "ANAN customer"}</span>
                {review.user.phone && <span className="text-[#94969F]">· {review.user.phone}</span>}
              </div>

              {review.title && <p className="mt-2 text-sm font-bold text-[#282C3F]">{review.title}</p>}
              {review.body && <p className="mt-1 whitespace-pre-line text-xs leading-5 text-[#535766]">{review.body}</p>}

              {review.storeReply && (
                <div className="mt-3 rounded-[4px] border-l-2 border-[#FF3F6C] bg-[#FFF5F8] p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#FF3F6C]">Seller reply</p>
                  <p className="mt-1 whitespace-pre-line text-xs leading-5 text-[#535766]">{review.storeReply.body}</p>
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-[#94969F]">
                <p>Delivered: {new Date(review.verifiedPurchaseAt).toLocaleDateString("en-BD")}</p>
                <p>Reviewed: {new Date(review.createdAt).toLocaleDateString("en-BD")}</p>
                {review.adminNote && <p className="col-span-2">Note: {review.adminNote}</p>}
              </div>

              <label className="mt-3 block text-xs font-semibold text-[#535766]">
                Moderation note
                <textarea
                  rows={2}
                  maxLength={500}
                  value={notes[review.id] ?? review.adminNote ?? ""}
                  onChange={(e) => setNotes((old) => ({ ...old, [review.id]: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#EAEAEC] p-2 text-sm"
                  placeholder="Reason for hiding or republishing (optional)"
                />
              </label>

              <div className="mt-3 flex flex-wrap gap-2">
                {review.status === "PUBLISHED" ? (
                  <button
                    disabled={busy === review.id}
                    onClick={() => void moderate(review, "HIDE")}
                    className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50"
                  >
                    Hide review
                  </button>
                ) : (
                  <button
                    disabled={busy === review.id}
                    onClick={() => void moderate(review, "PUBLISH")}
                    className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    Republish
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}