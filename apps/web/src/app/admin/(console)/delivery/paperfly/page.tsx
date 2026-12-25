import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminPaperflyAccount } from "@/components/admin-paperfly-account";
import { AdminPaperflyOperations } from "@/components/admin-paperfly-operations";

export const metadata = { title: "Central Paperfly account — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminPaperflyAccountPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminPaperflyAccount />
      <AdminPaperflyOperations />
    </div>
  );
}
