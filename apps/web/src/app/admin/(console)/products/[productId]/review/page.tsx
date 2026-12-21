import { AdminProductReviewWorkspace } from "@/components/admin-product-review-workspace";

type Context = { params: Promise<{ productId: string }> };

export const metadata = { title: "Review product — ANAN Admin" };

export default async function AdminProductReviewPage({ params }: Context) {
  const { productId } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) {
    return <p className="text-[12.5px] text-[#FF5722]">Invalid product ID.</p>;
  }
  return <AdminProductReviewWorkspace productId={productId} />;
}