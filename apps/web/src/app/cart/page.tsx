import { SiteHeader } from "@/components/site-header";
import { CustomerCart } from "@/components/customer-cart";

export const dynamic = "force-dynamic";

export const metadata = { title: "Shopping cart — ANAN", description: "Review your ANAN shopping cart." , robots: { index: false, follow: false } };
export default function CartPage() { return <main className="commerce-page"><SiteHeader/><CustomerCart/></main>; }
