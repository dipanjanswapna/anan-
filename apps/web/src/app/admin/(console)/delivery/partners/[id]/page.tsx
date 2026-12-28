import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { CourierConfig } from "@/components/courier-config";
export const metadata = { title: "Courier config — ANAN Admin", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <AdminDeliveryNav />
      <CourierConfig scope="admin" partnerKey={id} />
    </div>
  );
}
