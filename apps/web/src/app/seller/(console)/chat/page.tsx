import type { Metadata } from "next";
import { MarketplaceChat } from "@/components/chat/marketplace-chat";
import { SellerCannedReplies } from "@/components/panel/seller-panels";

export const metadata: Metadata = {
  title: "Customer messages — ANAN Seller Centre",
  description: "Answer buyer product questions and manage product conversations.",
  robots: { index: false, follow: false },
};

export default function SellerChatPage() {
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.18em] text-[#C21847]">Buyer communication</p>
          <h1 className="mt-0.5 text-[22px] font-extrabold tracking-[-.03em] text-[#282C3F]">Messages</h1>
          <p className="mt-1 text-[11.5px] text-[#535766]">Product-aware conversations from your store, with unread, archive and safety controls.</p>
        </div>
        <span className="rounded-full border border-[#EAEAEC] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#535766]">
          Seller-only inbox · approved store
        </span>
      </div>
      <SellerCannedReplies />
      <MarketplaceChat mode="seller" />
    </div>
  );
}
