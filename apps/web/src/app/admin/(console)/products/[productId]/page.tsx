import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminProductEditor } from "@/components/admin-product-editor";

type Category = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null };
type Context = { params: Promise<{ productId: string }> };
const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getCategories(): Promise<{ items: Category[]; failed: boolean }> {
  try {
    const response = await serverFetch(`${apiUrl}/catalog/categories`, { cache: "no-store" });
    if (!response.ok) return { items: [], failed: true };
    const payload = await response.json();
    return { items: Array.isArray(payload) ? (payload as Category[]) : [], failed: false };
  } catch {
    return { items: [], failed: true };
  }
}

export const metadata = { title: "Edit product — ANAN Admin", description: "Edit an ANAN product listing." };

export default async function EditAdminProductPage({ params }: Context) {
  const { productId } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) {
    return <p className="text-[12.5px] text-[#FF5722]">Invalid product ID.</p>;
  }
  const { items: categories, failed } = await getCategories();
  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#C21847]">
          <ArrowLeft size={13} aria-hidden /> Product review
        </Link>
        <header className="mt-3">
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Edit listing</h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-5 text-[#535766]">
            Edit details, colours, sizes, SKU, stock and pictures. Saving does not change the listing status — approve, reject, suspend or restore it from the review queue.
          </p>
        </header>
      </div>
      {!categories.length && (
        <p role="alert" className="rounded-[4px] border border-[#FBE6C8] bg-[#FFFBF3] p-3 text-[11.5px] leading-5 text-[#8A6A2F]">
          {failed
            ? "Categories could not be loaded. The catalogue API did not answer. Refresh this page in a moment."
            : "No product categories exist yet. Add a Mother Category, a Category and a Subcategory in Admin → Categories first, then refresh this page."}
        </p>
      )}
      <AdminProductEditor productId={productId} categories={categories} />
    </div>
  );
}
