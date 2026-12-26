import { serverFetch } from "@/lib/server-fetch";
import Link from "next/link";
import { ArrowLeft, ImageIcon, ShieldCheck, Sparkles } from "lucide-react";
import { SellerProductCreateForm } from "@/components/seller-product-form";

type Category = { id: string; nameEn: string; nameBn: string | null; slug: string; parentId: string | null };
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

export const metadata = { title: "Add a product — ANAN Seller Centre", description: "Create a new ANAN product listing as a draft." };

export default async function NewSellerProductPage() {
  const { items: categories, failed } = await getCategories();
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 sm:space-y-6">
      <header className="rounded-[4px] border border-[var(--color-border)] bg-white p-5 shadow-[0_1px_2px_rgba(40,44,63,.04)] sm:p-7">
        <Link href="/seller/products" className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.08em] text-[var(--color-brand-hover)] transition hover:text-[var(--color-brand-primary)]">
          <ArrowLeft size={12} aria-hidden /> Your products
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--color-brand-hover)]"><Sparkles size={11} aria-hidden /> New listing</p>
            <h1 className="mt-1.5 text-[24px] font-extrabold leading-tight tracking-[-.02em] text-[var(--color-text-main)] sm:text-[28px]">Add a product</h1>
            <p className="mt-2 max-w-2xl text-[12px] leading-5 text-[var(--color-text-sub)] sm:text-[12.5px]">Fill the details once. Pick colours from a palette or add your own, set each colour × size stock and SKU, then add one picture for every colour. It saves as a private draft, so customers see nothing until Admin approves the listing.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            ["1", "Add details"],
            ["2", "Pick variants, then upload pictures"],
            ["3", "Save draft"],
          ].map(([step, text]) => (
            <span key={step} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[var(--color-text-sub)]">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-[var(--color-brand-tint)] text-[9px] font-extrabold text-[var(--color-brand-hover)]">{step}</span>
              {text}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[var(--color-text-sub)]"><ImageIcon size={11} aria-hidden /> Upload pictures before saving</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[var(--color-text-sub)]"><ShieldCheck size={11} aria-hidden /> Saved as a private draft</span>
        </div>
      </header>
      {!categories.length && (
        <p role="alert" className="rounded-xl border border-[#FBE6C8] bg-[#FFFBF3] p-3 text-[11.5px] leading-5 text-[#8A6A2F]">
          {failed
            ? "Categories could not be loaded. The catalogue API did not answer. Refresh this page in a moment."
            : "No product categories exist yet. Ask Admin to add a Mother Category, a Category and a Subcategory in Admin → Categories, then refresh this page."}
        </p>
      )}
      <SellerProductCreateForm categories={categories} />
    </div>
  );
}
