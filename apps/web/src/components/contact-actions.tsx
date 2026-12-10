"use client";

import { MessageCircle, Phone } from "lucide-react";

/** Bangladesh numbers only: 01XXXXXXXXX becomes the 8801… wa.me form. */
export function whatsappNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[^\d]/g, "");
  if (/^01\d{9}$/.test(digits)) return `88${digits}`;
  if (/^8801\d{9}$/.test(digits)) return digits;
  if (/^1\d{9}$/.test(digits)) return `880${digits}`;
  return null;
}

export function ContactActions({
  phone,
  name,
  orderRef,
  size = "sm",
}: {
  phone?: string | null;
  name?: string | null;
  orderRef?: string | null;
  size?: "sm" | "xs";
}) {
  const tel = (phone ?? "").replace(/[^\d+]/g, "");
  const wa = whatsappNumber(phone);
  const message = `Assalamu alaikum${name ? ` ${name}` : ""}, ANAN${orderRef ? ` order ${orderRef}` : " order"} somporke kotha bolchi.`;
  const base =
    size === "xs"
      ? "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold"
      : "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold";
  if (!tel) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <a href={`tel:${tel}`} aria-label={`Call ${name ?? "the customer"}`} className={`${base} border-[#E3EAF3] bg-[#F7FAFF] text-[#3D6EA8] transition hover:border-[#BFD4EC]`}>
        <Phone size={11} aria-hidden /> Call
      </a>
      {wa ? (
        <a
          href={`https://wa.me/${wa}?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`WhatsApp ${name ?? "the customer"}`}
          className={`${base} border-[#DCEFE4] bg-[#F5FBF7] text-[#2E7D5B] transition hover:border-[#B7DEC9]`}
        >
          <MessageCircle size={11} aria-hidden /> WhatsApp
        </a>
      ) : null}
    </span>
  );
}
