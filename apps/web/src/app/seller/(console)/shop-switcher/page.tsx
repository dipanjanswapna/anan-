"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
type Shop = { id: string; storeName: string; storeSlug: string; rolePreset?: string };
const ROLE_BN: Record<string, string> = { MANAGER: "ম্যানেজার", ORDER: "অর্ডার কর্মী", PRODUCT: "পণ্য কর্মী", CHAT: "চ্যাট কর্মী", FINANCE: "হিসাব কর্মী", CUSTOM: "কাস্টম" };
export default function ShopSwitcherPage() {
  const [shops, setShops] = useState<Shop[]>([]);
  useEffect(() => {
    fetch("/api/seller/shop/my-shops", { cache: "no-store" })
      .then((r) => r.json()).then((d) => setShops(d.staffShops ?? [])).catch(() => setShops([]));
  }, []);
  return (
    <div className="mx-auto max-w-lg space-y-3 p-4">
      <h1 className="text-lg font-extrabold text-[#282C3F]">কোন দোকানে কাজ করবেন?</h1>
      <p className="text-xs text-[#535766]">আপনি একাধিক দোকানের কর্মচারী। একটি দোকান বেছে নিন — শুধু অনুমতির বোতামগুলো দেখবেন।</p>
      {shops.map((s) => (
        <Link key={s.id} href="/seller/dashboard" className="block rounded-xl border border-[#EAEAEC] bg-white p-4 hover:border-brand-300">
          <p className="font-extrabold text-[#282C3F]">{s.storeName}</p>
          <p className="text-xs text-[#535766]">কর্মচারী: {ROLE_BN[s.rolePreset ?? ""] ?? s.rolePreset} · /shop/{s.storeSlug}</p>
        </Link>
      ))}
      {shops.length === 0 ? <p className="text-sm text-[#535766]">কোনো দোকান পাওয়া যায়নি।</p> : null}
    </div>
  );
}
