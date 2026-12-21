"use client";

import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";

type Item = { id: string; section: string; field: string; issue: string; resolvedAt: string | null };

export function SellerReviewFeedback({ productId }: { productId: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch(`/api/seller/products/${productId}/review-items`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((payload) => { if (alive) setItems(Array.isArray(payload) ? payload : payload?.items ?? []); })
      .catch(() => { if (alive) setItems([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [productId]);

  const open = items.filter((i) => !i.resolvedAt);
  if (loading || open.length === 0) return null;

  return (
    <div className="rounded-[4px] border border-amber-200 bg-amber-50 p-4">
      <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-amber-700">
        <AlertCircle size={13} aria-hidden /> Changes requested by reviewer
      </p>
      <ul className="mt-2 space-y-1.5">
        {open.map((item) => (
          <li key={item.id} className="text-[12px] text-amber-800">
            <span className="font-bold">{item.section}</span> → {item.field}: {item.issue}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-amber-700">Update the highlighted information and resubmit this listing for review.</p>
    </div>
  );
}