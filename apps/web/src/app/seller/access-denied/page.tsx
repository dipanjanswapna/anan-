import Link from "next/link";

export default function SellerAccessDeniedPage() {
  return (
    <main className="container-shell max-w-md py-12 text-center">
      <h1 className="text-[24px] font-extrabold text-[#282C3F]">Access denied</h1>
      <p className="mt-2 text-[12.5px] text-[#535766]">
        You do not have permission to view this page. Contact your store owner if you need access.
      </p>
      <Link href="/seller/dashboard" className="mt-6 inline-block text-[12px] font-bold text-[#C21847] hover:underline">
        Back to dashboard
      </Link>
    </main>
  );
}