"use client";

import Link from "next/link";
import { ArrowRight, PackageCheck, Store, RotateCcw } from "lucide-react";

const actions = [
  { href: "/admin/products", label: "Review listings", detail: "Approve or reject seller products", icon: PackageCheck },
  { href: "/admin/seller-applications", label: "Review applications", detail: "New seller store applications", icon: Store },
  { href: "/admin/returns", label: "Handle returns", detail: "Returns and disputes", icon: RotateCcw },
  { href: "/admin/orders", label: "View orders", detail: "Customer orders and fulfilment", icon: ArrowRight },
  { href: "/admin/cms", label: "Edit CMS", detail: "Hero slides, banners, blog", icon: ArrowRight },
  { href: "/admin/media", label: "Media library", detail: "Upload and manage images", icon: ArrowRight },
];

export function AdminQuickActions() {
  return (
    <section aria-label="Quick actions">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-extrabold text-[#282C3F]">Quick actions</h2>
          <p className="mt-0.5 text-[11.5px] text-[#535766]">Jump to common tasks in one click.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {actions.map((action) => (
          <Link
            key={action.href}
            href={action.href}
            className="group flex flex-col rounded-[4px] border border-[#EAEAEC] bg-white p-3 transition hover:border-[#D4D5D9] hover:shadow-[0_2px_16px_4px_rgba(40,44,63,.07)]"
          >
            <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-[#FFF0F4] text-[#C21847] transition group-hover:bg-[#D61C4E] group-hover:text-white">
              <action.icon size={15} aria-hidden />
            </span>
            <span className="mt-2 text-[12px] font-bold text-[#282C3F]">{action.label}</span>
            <span className="mt-0.5 text-[10px] leading-4 text-[#5F636E]">{action.detail}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
