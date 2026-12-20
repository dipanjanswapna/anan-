"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ImagePlus, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { ProductBuilder, type BuilderCategory, type BuilderProduct, type ProductPayload } from "@/components/product-builder";
import { ProductVersions } from "@/components/product-versions";
import { prepareImageBlob } from "@/lib/prepare-image";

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
  status: string;
  isPrimary: boolean;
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyImage, setBusyImage] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState("");
  const [colour, setColour] = useState("");
  const [versionKey, setVersionKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/api/admin/products/${productId}`)
      .then((data) => {
        if (!alive) return;
        const next = data.product as AdminProduct;
        setProduct(next);
        setImages((next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) })));
        const names = Array.from(new Set((next.variants ?? []).map((variant) => variant.colorName).filter(Boolean)));
        setColour(names[0] ?? "");
      })
      .catch((reason) => { if (alive) setError(reason instanceof Error ? reason.message : "Unable to load this product."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [productId]);

  async function reload() {
    const data = await api(`/api/admin/products/${productId}`);
    const next = data.product as AdminProduct;
    setProduct(next);
    setImages((next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) })));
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
      setProduct(next);
      setImages((next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) })));
      const names = Array.from(new Set((next.variants ?? []).map((variant) => variant.colorName).filter(Boolean)));
      setColour((current) => (current && names.includes(current) ? current : names[0] ?? ""));
      setMessage(data.message || "Listing updated.");
      setVersionKey((key) => key + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the listing.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadImage() {
    if (!product || !file) { setError("Choose an image first."); return; }
    if (!altText.trim()) { setError("Add short alt text (what the picture shows)."); return; }
    const colours = Array.from(new Set((product.variants ?? []).map((variant) => variant.colorName).filter(Boolean)));
    if (colours.length > 0 && !colour) { setError("Pick the colour this picture shows."); return; }
    setUploading(true);
    setError("");
    setMessage("");
    try {
      const prepared = await prepareImageBlob(file);
      const params = new URLSearchParams({ altText: altText.trim() });
      if (colour) params.set("colorName", colour);
      const response = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}/images/direct/stream?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": prepared.contentType },
        body: prepared.blob,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to store the image.");
      const image = payload.image as AdminImage;
      setImages((current) => [...current, { ...image, url: imageUrl(image) }]);
      if (product.images) setProduct((current) => (current ? { ...current, images: [...(current.images ?? []), image], _count: { images: (current._count?.images ?? 0) + 1, reviews: current._count?.reviews ?? 0 } } : current));
      setFile(null);
      setAltText("");
      const input = document.getElementById("admin-edit-image-file") as HTMLInputElement | null;
      if (input) input.value = "";
      setMessage("Image added.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function makePrimary(imageId: string) {
    if (!product) return;
    setBusyImage(imageId);
    setError("");
    try {
      const data = await api(`/api/admin/products/${encodeURIComponent(product.id)}/images/${encodeURIComponent(imageId)}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "primary" }),
      });
      if (Array.isArray(data.images)) setImages((data.images as AdminImage[]).map((image) => ({ ...image, url: imageUrl(image) })));
      setMessage(data.message || "Default picture updated.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to set the default picture.");
    } finally { setBusyImage(""); }
  }

  async function removeImage(imageId: string) {
    if (!product) return;
    if (!window.confirm("Remove this picture from the product?")) return;
    setBusyImage(imageId);
    setError("");
    try {
      const data = await api(`/api/admin/products/${encodeURIComponent(product.id)}/images/${encodeURIComponent(imageId)}`, { method: "DELETE" });
      if (Array.isArray(data.images)) setImages((data.images as AdminImage[]).map((image) => ({ ...image, url: imageUrl(image) })));
      else setImages((current) => current.filter((image) => image.id !== imageId));
      setMessage(data.message || "Picture removed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to remove the picture.");
    } finally { setBusyImage(""); }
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

  const colours = Array.from(new Set((product.variants ?? []).map((variant) => variant.colorName).filter(Boolean)));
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
            previewImageUrl={images.find((image) => image.isPrimary)?.url ?? images[0]?.url ?? null}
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
            <div className="flex justify-between gap-2"><dt>Pictures</dt><dd className="font-semibold text-[#282C3F]">{images.length} / 8</dd></div>
          </dl>
          {product.status === "APPROVED" && (
            <Link href={`/products/${encodeURIComponent(product.slug)}`} className="mt-3 inline-flex items-center rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[11px] font-bold text-[#535766] hover:border-brand-300">View public page</Link>
          )}
        </section>

        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#282C3F]"><ImagePlus size={15} aria-hidden /> Product pictures</h2>
          <p className="mt-1 text-[11px] leading-5 text-[#535766]">Add a picture for each colour. The first picture is the default picture across the shop.</p>
          {images.length > 0 ? (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {images.map((image) => (
                <figure key={image.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6]">
                  {imageUrl(image) ? <img src={imageUrl(image) as string} alt={image.altText} className="aspect-square w-full object-cover" /> : <div className="aspect-square" />}
                  <figcaption className="bg-white px-1.5 py-1 text-[9.5px] text-[#5F636E]">
                    <span className="flex items-center justify-between gap-1">
                      <span className="truncate">{image.colorName || "General"}{image.isPrimary ? " · default" : ""}</span>
                      {!image.isPrimary && (
                        <button type="button" disabled={busyImage === image.id} onClick={() => void makePrimary(image.id)} className="shrink-0 rounded px-1 py-0.5 text-[9px] font-bold text-[#2E7D5B] hover:bg-[#EFF7F2] disabled:opacity-40">Set default</button>
                      )}
                      <button type="button" disabled={busyImage === image.id} aria-label={`Remove ${image.altText}`} title="Remove picture" onClick={() => void removeImage(image.id)} className="shrink-0 rounded p-0.5 text-[#B4534F] hover:bg-rose-50 disabled:opacity-40"><Trash2 size={11} aria-hidden /></button>
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-[4px] border border-dashed border-[#D4D5D9] p-4 text-center text-[11.5px] text-[#5F636E]">No picture yet.</p>
          )}
          <div className="mt-4 grid gap-3">
            {colours.length > 0 && (
              <label className="block text-[11px] font-bold text-[#535766]">Colour / SKU
                <select value={colour} onChange={(event) => setColour(event.target.value)} className="mt-1.5 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-sm outline-none focus:border-brand-400">
                  {colours.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            )}
            <label className="block text-[11px] font-bold text-[#535766]">Image file
              <input id="admin-edit-image-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-1.5 block w-full text-[11px] file:mr-2 file:rounded file:border-0 file:bg-[#F5F5F6] file:px-2.5 file:py-1.5 file:text-[11px] file:font-bold file:text-brand-700" />
            </label>
            <label className="block text-[11px] font-bold text-[#535766]">Alt text
              <input value={altText} onChange={(event) => setAltText(event.target.value)} maxLength={180} placeholder="Describe the product" className="mt-1.5 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-sm outline-none focus:border-brand-400" />
            </label>
            <button type="button" onClick={() => void uploadImage()} disabled={uploading || !file} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-xs font-bold text-[#535766] hover:border-brand-300 disabled:opacity-50">
              {uploading ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <ImagePlus size={14} aria-hidden />} Upload image
            </button>
          </div>
        </section>

        <ProductVersions
          productId={product.id}
          basePath="/api/admin/products"
          refreshKey={versionKey}
          onRestored={(restored, restoredMessage) => {
            const next = restored as AdminProduct;
            setProduct(next);
            setImages((next.images ?? []).map((image) => ({ ...image, url: imageUrl(image) })));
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
