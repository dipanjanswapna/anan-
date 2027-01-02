import { SellerDashboard } from "@/components/seller-dashboard";
import { SellerDashboardPanel } from "@/components/panel/seller-panels";

export const metadata = { title: "Overview — ANAN Seller Centre", description: "Manage your ANAN seller orders and fulfilment." };

export default function SellerDashboardPage() {
  return (<div className="compact-page grid gap-4"><SellerDashboardPanel /><SellerDashboard /></div>);
}
