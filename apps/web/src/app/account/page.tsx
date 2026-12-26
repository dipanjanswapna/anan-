import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { AccountPortal } from "@/components/account/account-portal";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "My account — ANAN",
  description: "Your ANAN orders, coupons, wallet, loyalty points, profile and delivery addresses.",
  robots: { index: false, follow: false } };

export default function AccountPage() {
  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <AccountPortal />
      <SiteFooter />
    </main>
  );
}
