import { SiteHeader } from "@/components/site-header";
import { PaymentResult } from "@/components/payment-result";

export const metadata = { title: "Payment cancelled — ANAN", description: "Your online payment was cancelled before it completed." , robots: { index: false, follow: false } };

export default async function CheckoutCancelPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <PaymentResult outcome="cancel" orderId={typeof order === "string" ? order.slice(0, 64) : undefined} />
    </main>
  );
}
