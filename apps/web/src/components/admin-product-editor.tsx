"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { ProductBuilder, type BuilderCategory, type BuilderProduct, type DuplicateMatch, type ProductPayload } from "@/components/product-builder";
import { MediaStudio } from "@/components/media-studio";
import { ProductVersions } from "@/components/product-versions";

type AdminProduct = Omit<BuilderProduct, "categoryId"> & {
  slug: string;
  status: string;
  reviewNotes: string | null;
  category: { id: string; nameEn: string };
  seller?: { id: string; storeName: string; storeSlug: string };
  images: AdminImage[];
  _count?: { images: number; reviews: number };
};
type AdminImage = {
  id: string;
  url: string | null;
  publicUrl?: string | null;
  altText: string;
  colorName: string | null;
  status?: string;
  isPrimary: boolean;
  sortOrder?: number;
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

function toBuilderProduct(product: AdminProduct): BuilderProduct {
  return { ...product, categoryId: product.category.id };
}

function imageUrl(image: AdminImage) {
  return image.url ?? image.publicUrl ?? null;
}

export function AdminProductEditor({ productId, categories }: { productId: string; categories: BuilderCategory[] }) {
  const [product, setProduct] = useState<AdminProduct | null>(null);
  const [images, setImages] = useState<AdminImage[]>([]);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [versionKey, setVersionKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/api/admin/products/${productId}`)
      .then((data) => {
        if (!alive) return;
        const next = data.product as AdminProduct;
        const rows = (next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) }));
        setProduct(next);
        setImages(rows);
        setPreviewImageUrl(rows.find((image) => image.isPrimary)?.url ?? rows[0]?.url ?? null);
      })
      .catch((reason) => { if (alive) setError(reason instanceof Error ? reason.message : "Unable to load this product."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [productId]);

  async function reload() {
    const data = await api(`/api/admin/products/${productId}`);
    const next = data.product as AdminProduct;
    const rows = (next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) }));
    setProduct(next);
    setImages(rows);
    setPreviewImageUrl(rows.find((image) => image.isPrimary)?.url ?? rows[0]?.url ?? null);
  }

  async function save(payload: ProductPayload) {
    if (!product) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = await api(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const next = data.product as AdminProduct;
      const rows = (next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) }));
      setProduct(next);
      setImages(rows);
      setPreviewImageUrl(rows.find((image) => image.isPrimary)?.url ?? rows[0]?.url ?? null);
      setMessage(data.message || "Listing updated.");
      setVersionKey((key) => key + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the listing.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="py-20 text-center text-sm text-[#535766]">Loading product…</p>;
  if (!product) {
    return (
      <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-10 text-center">
        <p className="font-bold text-[#282C3F]">Product unavailable</p>
        <p className="mt-2 text-sm text-rose-700">{error || "Unable to load this product."}</p>
        <Link href="/admin/products" className="mt-4 inline-block text-xs font-bold text-brand-700 underline">Back to product review</Link>
      </div>
    );
  }

  const locked = product.status === "SUSPENDED" || product.status === "ARCHIVED";
  const productType = product.productType as BuilderProduct["productType"];
  const mapped = toBuilderProduct({
    ...product,
    productType,
    reviewNotes: product.reviewNotes ?? null,
  });

  return (
    <div className="grid gap-5">
      <div className="min-w-0">
        {message && <p role="status" className="mb-4 flex items-start gap-2 rounded-[4px] bg-emerald-50 p-3 text-xs leading-5 text-emerald-700"><CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden />{message}</p>}
        {error && <p role="alert" className="mb-4 flex items-start gap-2 rounded-[4px] bg-red-50 p-3 text-xs leading-5 text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
        {locked ? (
          <div className="rounded-[4px] border border-rose-200 bg-rose-50 p-5 text-sm leading-6 text-rose-800">
            <p className="font-extrabold">This listing is {product.status === "ARCHIVED" ? "archived" : "suspended"}.</p>
            <p className="mt-1 text-xs leading-5">Restore it from the review queue before editing its details.</p>
          </div>
        ) : (
          <ProductBuilder
            key={product.id + product.status}
            categories={categories}
            product={mapped}
            submitLabel="Save changes"
            onSubmit={save}
            busy={busy}
            error=""
            message=""
            mediaCount={images.length}
            previewImageUrl={previewImageUrl ?? images.find((image) => image.isPrimary)?.url ?? images[0]?.url ?? null}
            mediaSlot={({ colours, videoUrl, setVideoUrl }) => (
              <MediaStudio
                scope="admin"
                productId={product.id}
                embedded
                colours={colours}
                videoUrl={videoUrl}
                onVideoUrlChange={setVideoUrl}
                onChange={(rows) => {
                  setImages(rows.map((row) => ({ ...row, url: row.publicUrl })));
                  setPreviewImageUrl(rows.find((image) => image.isPrimary)?.publicUrl ?? rows[0]?.publicUrl ?? null);
                }}
              />
            )}
            duplicateLookup={async (name) => {
              if (!product.seller?.id) return [];
              try {
                const response = await fetch(`/api/admin/products/duplicates?sellerId=${encodeURIComponent(product.seller.id)}&name=${encodeURIComponent(name)}`, { cache: "no-store" });
                if (!response.ok) return [];
                const payload = await response.json();
                return (payload.duplicates ?? []).filter((item: DuplicateMatch) => item.id !== product.id) as DuplicateMatch[];
              } catch {
                return [];
              }
            }}
          />
        )}
      </div>
      <aside className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#282C3F]">Listing summary</h2>
            <span className="badge bg-[#F5F5F6] text-[#282C3F]">{product.status.replaceAll("_", " ")}</span>
          </div>
          <dl className="mt-3 grid gap-2 text-[11.5px] text-[#535766]">
            <div className="flex justify-between gap-2"><dt>Product code</dt><dd className="font-mono font-bold text-[#282C3F]">{product.productCode}</dd></div>
            <div className="flex justify-between gap-2"><dt>Seller</dt><dd className="font-semibold text-[#282C3F]">{product.seller?.storeName ?? "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt>Pictures</dt><dd className="font-semibold text-[#282C3F]">{images.length} / 20</dd></div>
            <div className="flex justify-between gap-2"><dt>Default picture</dt><dd className="font-semibold text-[#282C3F]">{images.find((image) => image.isPrimary) ? "Set" : "Not set"}</dd></div>
          </dl>
          {product.status === "APPROVED" && (
            <Link href={`/products/${encodeURIComponent(product.slug)}`} className="mt-3 inline-flex items-center rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[11px] font-bold text-[#535766] hover:border-brand-300">View public page</Link>
          )}
        </section>

        <ProductVersions
          productId={product.id}
          basePath="/api/admin/products"
          refreshKey={versionKey}
          onRestored={(restored, restoredMessage) => {
            const next = restored as AdminProduct;
            const rows = (next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) }));
            setProduct(next);
            setImages(rows);
            setPreviewImageUrl(rows.find((image) => image.isPrimary)?.url ?? rows[0]?.url ?? null);
            setMessage(restoredMessage);
            setVersionKey((key) => key + 1);
          }}
        />

        <button type="button" onClick={() => void reload().catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to reload."))} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 text-[11px] font-bold text-[#535766] hover:border-brand-300">
          <RefreshCw size={12} aria-hidden /> Reload from server
        </button>
      </aside>
    </div>
  );
}
