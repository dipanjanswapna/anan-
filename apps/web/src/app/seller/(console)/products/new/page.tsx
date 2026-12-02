import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SellerProductCreateForm } from "@/components/seller-product-form";

type Category = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null };
const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getCategories(): Promise<Category[]> {
  try {
    const response = await fetch(`${apiUrl}/catalog/categories`, { next: { revalidate: 300 } });
    if (!response.ok) return [];
    return (await response.json()) as Category[];
  } catch {
    return [];
  }
}

export const metadata = { title: "Add a product — ANAN Seller Centre", description: "Create a new ANAN product listing as a draft." };

export default async function NewSellerProductPage() {
  const categories = await getCategories();
  return (
    <div className="space-y-6">
      <div>
        <Link href="/seller/products" className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#FF3F6C]">
          <ArrowLeft size={13} aria-hidden /> Your products
        </Link>
        <header className="mt-3">
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">New listing</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Add a product</h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-5 text-[#535766]">The full Product Studio: media, pricing, inventory, colour × size variants with automatic SKU/barcode, size chart, specifications and SEO. It is saved as a private draft — nothing reaches customers until Admin approves it.</p>
        </header>
      </div>
      {!categories.length && (
        <p role="alert" className="rounded-[4px] border border-[#FFD9AE] bg-[#FFF8EC] p-3 text-[11.5px] leading-5 text-[#8A5A10]">
          Categories could not be loaded. Make sure the ANAN API is running, then refresh this page.
        </p>
      )}
      <SellerProductCreateForm categories={categories} />
    </div>
  );
}
