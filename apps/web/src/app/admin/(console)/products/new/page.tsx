import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminProductCreator } from "@/components/admin-product-creator";

type Category = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null; level?: number };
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

export const metadata = { title: "New product — ANAN Admin" };

export default async function AdminNewProductPage() {
  const categories = await getCategories();
  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#FF3F6C]">
          <ArrowLeft size={13} aria-hidden /> Product review
        </Link>
        <header className="mt-3">
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Admin authoring</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Create a product</h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-5 text-[#535766]">
            Build a listing on behalf of an approved seller using the same engine as the Seller Centre: product code, variants,
            SKU/barcode automation, size chart, specifications and SEO. Admin uploads are moderated by the reviewer who uploads them.
          </p>
        </header>
      </div>
      {!categories.length && (
        <p role="alert" className="rounded-[4px] border border-[#FFD9AE] bg-[#FFF8EC] p-3 text-[11.5px] leading-5 text-[#8A5A10]">
          Categories could not be loaded. Make sure the ANAN API is running, then refresh this page.
        </p>
      )}
      <AdminProductCreator categories={categories} />
    </div>
  );
}
