import { SellerDelivery } from "@/components/seller-delivery";
import { DeliveryHelpCards } from "@/components/delivery-help-cards";

export const metadata = { title: "ANAN Delivery (Admin) — ANAN Seller Centre", robots: { index: false, follow: false } };

export default function SellerDeliveryPage() {
  return (
    <div className="space-y-5">
      <SellerDelivery section="anan" />
      <DeliveryHelpCards />
    </div>
  );
}
