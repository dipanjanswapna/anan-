import { AdminCourierApprovals } from "@/components/admin-courier-approvals";
import { AdminDeliveryNav } from "@/components/admin-delivery-nav";

export const metadata = { title: "Seller account approvals — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminCourierApprovalsPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminCourierApprovals />
    </div>
  );
}
