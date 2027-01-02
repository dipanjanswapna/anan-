import { SellerOrders } from "@/components/seller-orders";
import { SellerOrdersToolbar } from "@/components/panel/seller-panels";

export const metadata = {
  title: "Orders — ANAN Seller Centre",
  description: "Accept, cancel, pack and ship your ANAN seller orders.",
};

export default function SellerOrdersPage() {
  return (<div className="compact-page"><SellerOrdersToolbar /><SellerOrders /></div>);
}
