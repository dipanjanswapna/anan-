import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminLocationMappings } from "@/components/admin-location-mappings";

export const metadata = { title: "Courier location mapping — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminLocationMappingsPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminLocationMappings />
    </div>
  );
}
