"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Counts = {
  products: number; images: number; applications: number; returns: number;
  orders: number; notifications: number; sellers: number;
};

const cards = [
  { key: "products" as const, label: "Listings to review", href: "/admin/products" },
  { key: "images" as const, label: "Images to review", href: "/admin/product-images" },
  { key: "applications" as const, label: "Seller applications", href: "/admin/seller-applications" },
  { key: "returns" as const, label: "Returns to action", href: "/admin/returns" },
  { key: "orders" as const, label: "Awaiting seller", href: "/admin/orders" },
  { key: "notifications" as const, label: "Unread alerts", href: "/admin/notifications" },
];

export function AdminLiveQueues() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/platform", { cache: "no-store" });
        if (!response.ok) throw new Error("unavailable");
        const payload = await response.json();
        if (!cancelled) {
          setCounts(payload.counts as Counts);
          setState("ready");
        }
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <section aria-label="Live operational queues">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-extrabold text-[#282C3F]">Live queues</h2>
          <p className="mt-0.5 text-[11.5px] text-[#535766]">Counts from the operations API, not estimates.</p>
        </div>
        <Link href="/admin/platform" className="text-[10px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] hover:underline">Readiness →</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => (
          <Link key={card.key} href={card.href} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,.07)]">
            <p className="text-[24px] font-extrabold leading-none text-[#282C3F]">
              {state === "loading" ? <span className="inline-block h-6 w-8 animate-pulse rounded bg-[#F5F5F6]" /> : state === "error" ? "—" : counts?.[card.key] ?? 0}
            </p>
            <p className="mt-1.5 text-[10.5px] leading-4 text-[#535766]">{card.label}</p>
          </Link>
        ))}
      </div>
      {state === "error" ? (
        <p className="mt-2 text-[10px] text-[#94969F]">Queue counts need an active Admin session.</p>
      ) : null}
    </section>
  );
}
