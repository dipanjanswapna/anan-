import { SellerProducts } from "@/components/seller-products";
import { SellerProductsPanel } from "@/components/panel/seller-panels";

export const metadata = { title: "Products — ANAN Seller Centre", description: "Create and manage your ANAN product listings." };

export default function SellerProductsPage() {
  return (<div className="compact-page grid gap-4"><SellerProductsPanel /><SellerProducts /></div>);
}
