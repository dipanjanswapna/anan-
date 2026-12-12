import { SiteHeader } from "@/components/site-header";
import { PaymentResult } from "@/components/payment-result";

export const metadata = { title: "Payment failed — ANAN", description: "What to do when an online payment is declined." , robots: { index: false, follow: false } };

export default async function CheckoutFailPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <PaymentResult outcome="fail" orderId={typeof order === "string" ? order.slice(0, 64) : undefined} />
    </main>
  );
}
