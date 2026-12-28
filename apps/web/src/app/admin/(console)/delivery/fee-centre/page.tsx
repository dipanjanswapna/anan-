import { AdminDeliveryNav } from "@/components/admin-delivery-nav";
import { AdminFeeCentre } from "@/components/delivery-fee-centre";
export const metadata = { title: "Delivery fee centre — ANAN Admin", robots: { index: false, follow: false } };
export default function Page() {
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <AdminDeliveryNav />
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Delivery fee determination</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#282C3F]">Fee control centre · ফি নিয়ন্ত্রণ কেন্দ্র</h1>
        <p className="mt-1 max-w-2xl text-[12px] leading-5 text-[#535766]">Admin policy → seller mode within bounds → zone + weight → free/promo → final customer fee and who bears the shortfall.</p>
      </header>
      <AdminFeeCentre />
    </div>
  );
}
