import { SiteHeader } from "@/components/site-header";
import { PaymentResult } from "@/components/payment-result";

export const metadata = { title: "Payment received — ANAN", description: "Check the confirmed status of your online payment." , robots: { index: false, follow: false } };

export default async function CheckoutSuccessPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <PaymentResult outcome="success" orderId={typeof order === "string" ? order.slice(0, 64) : undefined} />
    </main>
  );
}
