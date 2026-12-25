import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminPickupReview } from "@/components/admin-pickup-review";

export const metadata = { title: "Seller pickup addresses — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminPickupReviewPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminPickupReview />
    </div>
  );
}
