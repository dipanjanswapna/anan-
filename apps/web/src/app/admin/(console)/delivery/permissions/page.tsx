import { AdminCourierPermissions } from "@/components/admin-courier-permissions";
import { AdminDeliveryNav } from "@/components/admin-delivery-nav";

export const metadata = { title: "Courier permissions — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminCourierPermissionsPage() {
  return (
    <div className="space-y-4">
      <AdminDeliveryNav />
      <AdminCourierPermissions />
    </div>
  );
}
