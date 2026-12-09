import { AdminPayments } from "@/components/admin-payments";

export const metadata = { title: "Payment settings — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminPaymentsPage() {
  return <AdminPayments />;
}
