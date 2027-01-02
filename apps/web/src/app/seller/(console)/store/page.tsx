import { SellerStore } from "@/components/seller-store";
import { SellerStoreShare } from "@/components/panel/seller-panels";

export const metadata = { title: "Store profile — ANAN Seller Centre", description: "Manage your branded ANAN storefront, policies, verification, collections and reviews." };

export default function SellerStorePage() {
  return (<div className="compact-page grid gap-4"><SellerStoreShare /><SellerStore /></div>);
}
