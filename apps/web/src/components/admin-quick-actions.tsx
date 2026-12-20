"use client";

import Link from "next/link";
import { ArrowRight, PackageCheck, Store, RotateCcw } from "lucide-react";

const actions = [
  { href: "/admin/products", label: "Review listings", detail: "Approve or reject seller products", icon: PackageCheck },
  { href: "/admin/seller-applications", label: "Review applications", detail: "New seller store applications", icon: Store },
  { href: "/admin/returns", label: "Handle returns", detail: "Returns and disputes", icon: RotateCcw },
  { href: "/admin/orders", label: "View orders", detail: "Customer orders and fulfilment", icon: ArrowRight },
  { href: "/admin/cms", label: "Edit CMS", detail: "Hero slides, banners, blog", icon: ArrowRight },
  { href: "/admin/media", label: "Media library", detail: "Upload and manage files", icon: ArrowRight },
];

export function AdminQuickActions() {
  return (
    <section aria-label="Quick actions">
      <div className="mb-2 flex items-end justify-between gap-3">
        <div>
          <h2 className="compact-section-title">Quick actions</h2>
          <p className="text-[11.5px] text-[#535766]">Jump to common tasks in one click.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {actions.map((action) => (
          <Link
            key={action.href}
            href={action.href}
            className="compact-card group flex items-center gap-2 p-2.5 transition hover:border-[#D4D5D9]"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#C21847] transition group-hover:bg-[#D61C4E] group-hover:text-white">
              <action.icon size={14} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[12px] font-bold text-[#282C3F]">{action.label}</span>
              <span className="block truncate text-[10.5px] leading-4 text-[#5F636E]">{action.detail}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
