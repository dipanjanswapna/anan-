import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminDeliveryPartners } from "@/components/admin-delivery-partners";
export const metadata = { title: "Delivery partners — ANAN Admin", robots: { index: false, follow: false } };
export default function Page() {
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <AdminDeliveryNav />
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Delivery management</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#282C3F]">Partners, seller integration switch &amp; money</h1>
      </header>
      <AdminDeliveryPartners />
    </div>
  );
}
