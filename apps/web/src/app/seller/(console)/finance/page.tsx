import { SellerFinance } from "@/components/seller-finance";
import { SellerFinanceExtras } from "@/components/panel/seller-panels";

export const metadata = { title: "Finance — ANAN Seller Centre", description: "Track delivered earnings, commission, refunds and payout requests." };

export default function SellerFinancePage() {
  return (<div className="compact-page grid gap-4"><SellerFinanceExtras /><SellerFinance /></div>);
}
