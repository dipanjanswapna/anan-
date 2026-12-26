import { SiteHeader } from "@/components/site-header";
import { CustomerCheckout } from "@/components/customer-checkout";

export const dynamic = "force-dynamic";

export const metadata = { title: "Checkout — ANAN", description: "Choose a delivery address and place your COD order." , robots: { index: false, follow: false } };
export default function CheckoutPage() {
  return <main className="commerce-page"><SiteHeader/><CustomerCheckout/></main>;
}
