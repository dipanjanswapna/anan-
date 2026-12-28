"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The Admin delivery menu.
 *
 * One list for every delivery screen so the twelve entries of the brief are in
 * one place. An entry with an `href` goes to a page that exists. An entry
 * without one is not built yet, so it is shown as plain text with a "Not built
 * yet" tag: it never pretends to be a working page.
 */
type DeliveryNavItem = { label: string; href?: string; detail: string };

const ITEMS: DeliveryNavItem[] = [
  { label: "Delivery dashboard", href: "/admin/delivery", detail: "Courier switches and parcel counts" },
  { label: "Partners & money", href: "/admin/delivery/partners", detail: "Partner registry, seller integration switch, per-order money" },
  { label: "Fee control centre", href: "/admin/delivery/fee-centre", detail: "Zone rates, bounds, live preview, change history" },
  { label: "Courier providers", href: "/admin/delivery", detail: "API keys, mode and pickup store" },
  { label: "Central accounts", href: "/admin/delivery/pathao", detail: "ANAN-owned Pathao account and stores" },
  { label: "RedX account", href: "/admin/delivery/redx", detail: "ANAN-owned RedX account and pickup stores" },
  { label: "Paperfly account", href: "/admin/delivery/paperfly", detail: "ANAN-owned Paperfly account and health" },
  { label: "Location mapping", href: "/admin/delivery/location-mappings", detail: "Destination to courier location IDs" },
  { label: "Seller pickups", href: "/admin/delivery/pickups", detail: "Review seller pickup addresses" },
  { label: "Courier permissions", href: "/admin/delivery/permissions", detail: "Global and provider switches" },
  { label: "Seller account approvals", href: "/admin/delivery/approvals", detail: "Review seller courier accounts" },
  { label: "Seller courier accounts", href: "/admin/delivery", detail: "Connected status in the operations panel" },
  { label: "Pickup locations", href: "/admin/delivery/redx", detail: "Platform RedX pickup stores" },
  { label: "Shipments", href: "/admin/delivery", detail: "Parcel list in the pricing panel" },
  { label: "Tracking monitor", href: "/admin/delivery/partners", detail: "Shipment status and money board" },
  { label: "Returns & RTO", href: "/admin/returns", detail: "Return and dispute queue" },
  { label: "COD reconciliation", href: "/admin/delivery", detail: "COD settlement tab" },
  { label: "Booking failures", href: "/admin/delivery/booking-failures", detail: "Failed and retried courier bookings" },
  { label: "Delivery audit logs", href: "/admin/audit", detail: "Server audit log" },
];

export function AdminDeliveryNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Delivery management sections" className="rounded-[4px] border border-[#EAEAEC] bg-white p-2">
      <ul className="flex snap-x gap-1 overflow-x-auto soft-scrollbar">
        {ITEMS.map((item) => {
          const active = item.href ? pathname === item.href : false;
          const shared = item.href === "/admin/delivery" && pathname === "/admin/delivery";
          const isActive = active || shared;
          return (
            <li key={item.label} className="snap-start">
              {item.href ? (
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  title={item.detail}
                  className={`flex min-h-[34px] items-center whitespace-nowrap rounded-[4px] px-3 text-[11.5px] font-bold transition ${
                    isActive ? "bg-[#282C3F] text-white" : "text-[#535766] hover:bg-[#F5F5F6] hover:text-[#282C3F]"
                  }`}
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  title={`${item.detail} — not built yet`}
                  className="flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-[4px] px-3 text-[11.5px] font-semibold text-[#8E99A5]"
                >
                  {item.label}
                  <span className="rounded-full bg-[#F5F5F6] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[.08em] text-[#5F636E]">
                    Not built yet
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
