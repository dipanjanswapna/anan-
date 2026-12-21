"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/admin/products", label: "Product review" },
  { href: "/admin/products/analytics", label: "Review analytics" },
  { href: "/admin/products/settings", label: "Review settings" },
];

export function ProductReviewTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Product review sections" className="flex flex-wrap gap-2 border-b border-[#EAEAEC] pb-3">
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-[4px] px-3 py-1.5 text-[11.5px] font-bold uppercase tracking-[.06em] transition ${
              active
                ? "bg-brand-600 text-white"
                : "border border-[#EAEAEC] bg-white text-[#535766] hover:border-brand-300 hover:text-[#282C3F]"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}