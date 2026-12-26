import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SellerProductEditor } from "@/components/seller-product-form";
import { SellerReviewFeedback } from "@/components/seller-review-feedback";
import { SellerPreOrderPanel } from "@/components/seller-preorder-panel";

type Category = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null };
type Context = { params: Promise<{ productId: string }>; searchParams: Promise<{ created?: string }> };
const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getCategories(): Promise<Category[]> {
  try {
    const response = await serverFetch(`${apiUrl}/catalog/categories`, { next: { revalidate: 300 } });
    if (!response.ok) return [];
    return (await response.json()) as Category[];
  } catch {
    return [];
  }
}

export const metadata = { title: "Edit product — ANAN Seller Centre", description: "Edit your ANAN product listing." };

export default async function EditSellerProductPage({ params, searchParams }: Context) {
  const { productId } = await params;
  const { created } = await searchParams;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) {
    return <p className="text-[12.5px] text-[#FF5722]">Invalid product ID.</p>;
  }
  const categories = await getCategories();
  return (
    <div className="space-y-6">
      <div>
        <Link href="/seller/products" className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#C21847]">
          <ArrowLeft size={13} aria-hidden /> Your products
        </Link>
        <header className="mt-3">
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Edit listing</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Product details</h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-5 text-[#535766]">Stock, low-stock alerts and warehouse changes apply instantly. Changing name, price, description, images, variants or other shopper-facing details on a live product pauses the listing and sends it back to Admin for review.</p>
        </header>
      </div>
      <SellerReviewFeedback productId={productId} />
      <SellerProductEditor productId={productId} categories={categories} created={created === "1"} />
      <SellerPreOrderPanel productId={productId} />
    </div>
  );
}
