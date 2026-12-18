import { Bike } from "lucide-react";
export const metadata = { robots: { index: false, follow: false } };

export default function RiderLoginPage() {
  return (
    <section className="container-shell max-w-xl py-12">
      <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-6">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-[#282C3F]"><Bike size={22} className="text-brand-600" /> Rider sign-in</h1>
        <p className="mt-2 text-sm leading-6 text-[#535766]">ANAN own riders sign in here to see assigned deliveries. Sign in with the mobile number Admin registered for you.</p>
      </div>
    </section>
  );
}
