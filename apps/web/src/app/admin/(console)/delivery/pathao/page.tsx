import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminPathaoAccount } from "@/components/admin-pathao-account";
import { AdminPathaoLocations } from "@/components/admin-pathao-locations";

export const metadata = { title: "Central Pathao account — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminPathaoAccountPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminPathaoAccount />
      <AdminPathaoLocations />
    </div>
  );
}
