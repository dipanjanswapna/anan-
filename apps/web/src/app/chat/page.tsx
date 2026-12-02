import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { MarketplaceChat } from "@/components/chat/marketplace-chat";

export const metadata: Metadata = {
  title: "Messages — ANAN",
  description: "Chat with ANAN sellers about a product, stock, delivery, warranty or your order.",
  robots: { index: false, follow: false },
};

export default async function BuyerChatPage({
  searchParams,
}: {
  searchParams: Promise<{ product?: string; order?: string; c?: string }>;
}) {
  const query = await searchParams;
  return (
    <main className="min-h-screen bg-[#FAFAFB]">
      <SiteHeader />
      <div className="container-shell py-4 lg:py-6">
        <MarketplaceChat mode="buyer" initialProduct={query.product} initialOrder={query.order} initialConversation={query.c} />
      </div>
      <SiteFooter />
    </main>
  );
}
