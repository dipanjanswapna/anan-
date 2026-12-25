import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminRedxAccount } from "@/components/admin-redx-account";

export const metadata = { title: "Central RedX account — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminRedxAccountPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminRedxAccount />
    </div>
  );
}
