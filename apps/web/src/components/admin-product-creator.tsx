"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ImagePlus, LoaderCircle, PackagePlus, Rocket } from "lucide-react";
import { ProductBuilder, type BuilderCategory, type DuplicateMatch, type ProductPayload } from "@/components/product-builder";
import { MediaStudio, type StudioImage } from "@/components/media-studio";
import { prepareImageBlob } from "@/lib/prepare-image";

type Seller = { id: string; storeName: string; storeSlug: string; _count: { products: number } };
type CreatedProduct = { id: string; productCode: string; nameEn: string; slug: string; status: string };
type UploadedImage = { id: string; publicUrl: string | null; altText: string };

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

export function AdminProductCreator({ categories }: { categories: BuilderCategory[] }) {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sellerId, setSellerId] = useState("");
  const [publishNow, setPublishNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [created, setCreated] = useState<CreatedProduct | null>(null);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [colour, setColour] = useState("");
  const [colours, setColours] = useState<string[]>([]);
  const [mediaToken] = useState(() => `med${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
  const [imageCount, setImageCount] = useState(0);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  useEffect(() => {
    void api("/api/admin/products/sellers")
      .then((data) => {
        const list = (data.sellers ?? []) as Seller[];
        setSellers(list);
        setSellerId(list[0]?.id ?? "");
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load sellers."));
  }, []);

  async function create(payload: ProductPayload) {
    if (!sellerId) {
      setError("Choose the seller this product belongs to.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = await api("/api/admin/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, sellerId, publishNow, mediaToken }),
      });
      const rows = Array.isArray(payload.variants) ? payload.variants : [];
      const names = Array.from(new Set(rows.map((variant) => variant.colorName).filter(Boolean)));
      setColours(names);
      setColour(names[0] ?? "");
      const savedImages = (data.product?.images ?? []) as Array<{ id: string; url?: string | null; publicUrl?: string | null; altText: string }>;
      setImages(savedImages.map((image) => ({ id: image.id, publicUrl: image.url ?? image.publicUrl ?? null, altText: image.altText })));
      setCreated(data.product as CreatedProduct);
      setMessage(data.message || "Product created.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the product.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadImage() {
    if (!created || !file) {
      setError("Choose an image first.");
      return;
    }
    if (!altText.trim()) {
      setError("Add descriptive alt text for the image.");
      return;
    }
    setUploading(true);
    setError("");
    try {
      const prepared = await prepareImageBlob(file);
      const params = new URLSearchParams({ altText: altText.trim() });
      if (colour) params.set("colorName", colour);
      const response = await fetch(`/api/admin/products/${created.id}/images/direct/stream?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": prepared.contentType },
        body: prepared.blob,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to store the image.");
      setImages((current) => [...current, payload.image as UploadedImage]);
      setFile(null);
      setAltText("");
      const input = document.getElementById("admin-product-image-file") as HTMLInputElement | null;
      if (input) input.value = "";
      setMessage("Image added. It is live as soon as the listing is published.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function publish() {
    if (!created) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = await api(`/api/admin/products/${created.id}/review`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "APPROVE", notes: "Created and approved by ANAN Admin." }),
      });
      setCreated((current) => (current ? { ...current, status: "APPROVED" } : current));
      setMessage(data.message || "Product published to the catalogue.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not publish the product.");
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <div className="mt-6 grid gap-5 lg:grid-cols-[1.3fr_.9fr]">
        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5 sm:p-7">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={18} className={created.status === "APPROVED" ? "text-emerald-600" : "text-brand-600"} aria-hidden />
            <h2 className="text-base font-extrabold text-[#282C3F]">{created.status === "APPROVED" ? "Product is live" : "Product created"}</h2>
          </div>
          <p className="mt-2 text-sm text-[#535766]">{created.nameEn}</p>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-[4px] bg-[#fcfbfe] p-3">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-[#5F636E]">Product code</dt>
              <dd className="mt-1 font-mono text-sm font-bold text-[#282C3F]">{created.productCode}</dd>
            </div>
            <div className="rounded-[4px] bg-[#fcfbfe] p-3">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-[#5F636E]">Status</dt>
              <dd className="mt-1 text-sm font-bold text-[#282C3F]">{created.status === "APPROVED" ? "Approved & published" : "Draft — awaiting publish"}</dd>
            </div>
          </dl>
          {message && <p role="status" className="mt-4 rounded-[4px] bg-emerald-50 p-3 text-xs leading-5 text-emerald-700">{message}</p>}
          {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-[4px] bg-red-50 p-3 text-xs leading-5 text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />{error}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            {created.status === "APPROVED" ? (
              <Link href={`/products/${encodeURIComponent(created.slug)}`} className="inline-flex items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2.5 text-xs font-bold text-white">View public page</Link>
            ) : (
              <button onClick={() => void publish()} disabled={busy || images.length < 1} className="inline-flex items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Rocket size={14} aria-hidden />} Approve & publish
              </button>
            )}
            <button onClick={() => {       setCreated(null); setImages([]); setImageCount(0); setPreviewImageUrl(null); setMessage(""); setError(""); }} className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-4 py-2.5 text-xs font-bold text-[#535766] hover:border-brand-300">
              <PackagePlus size={14} aria-hidden /> Create another
            </button>
            <Link href="/admin/products" className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-4 py-2.5 text-xs font-bold text-[#535766] hover:border-brand-300">Back to review queue</Link>
          </div>
          {created.status !== "APPROVED" && images.length < 1 && <p className="mt-2 text-[11px] text-[#5F636E]">Add at least one image before publishing.</p>}
        </section>

        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#282C3F]"><ImagePlus size={15} aria-hidden /> Product images</h2>
          <p className="mt-1 text-[11px] leading-5 text-[#535766]">Pictures go live with the listing. The first picture becomes the default picture across the shop.</p>
          <div className="mt-4 grid gap-3">
            {colours.length > 0 && (
              <label className="block text-[11px] font-bold text-[#535766]">Colour / SKU
                <select value={colour} onChange={(event) => setColour(event.target.value)} className="mt-1.5 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-sm outline-none focus:border-brand-400">
                  {colours.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            )}
            <label className="block text-[11px] font-bold text-[#535766]">Image file
              <input id="admin-product-image-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-1.5 block w-full text-[11px] file:mr-2 file:rounded file:border-0 file:bg-[#F5F5F6] file:px-2.5 file:py-1.5 file:text-[11px] file:font-bold file:text-brand-700" />
            </label>
            <label className="block text-[11px] font-bold text-[#535766]">Alt text
              <input value={altText} onChange={(event) => setAltText(event.target.value)} maxLength={180} placeholder="Describe the product" className="mt-1.5 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-sm outline-none focus:border-brand-400" />
            </label>
            <button onClick={() => void uploadImage()} disabled={uploading || !file} className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-xs font-bold text-[#535766] hover:border-brand-300 disabled:opacity-50">
              {uploading ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <ImagePlus size={14} aria-hidden />} Upload image
            </button>
          </div>
          {images.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-2">
              {images.map((image) => (
                <div key={image.id} className="aspect-square overflow-hidden rounded-[4px] bg-[#F5F5F6]">
                  {image.publicUrl && (
                    <img src={image.publicUrl} alt={image.altText} className="h-full w-full object-cover" />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mt-6 grid gap-5">
      <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr] sm:items-end">
          <label className="field-label">
            Seller this product belongs to *
            <select value={sellerId} onChange={(event) => setSellerId(event.target.value)} className="field-input">
              {!sellers.length && <option value="">Loading approved sellers…</option>}
              {sellers.map((seller) => (
                <option key={seller.id} value={seller.id}>{seller.storeName} · {seller._count.products} products</option>
              ))}
            </select>
            <span className="field-hint">Only approved sellers can carry a listing. Stock and orders flow through their store.</span>
          </label>
          <label className="flex items-start gap-2.5 pb-1 text-[12px] font-semibold leading-5 text-[#535766]">
            <input type="checkbox" checked={publishNow} onChange={(event) => setPublishNow(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#FF3F6C]" />
            Publish immediately after creation (at least one picture is still required)
          </label>
        </div>
      </section>
      <ProductBuilder
        categories={categories}
        submitLabel="Create product"
        onSubmit={create}
        busy={busy}
        error={error}
        message={message}
        mediaCount={imageCount}
        previewImageUrl={previewImageUrl}
        mediaSlot={({ colours: studioColours, videoUrl, setVideoUrl }) => (
          <MediaStudio
            scope="admin"
            token={mediaToken}
            embedded
            colours={studioColours}
            videoUrl={videoUrl}
            onVideoUrlChange={setVideoUrl}
            onChange={(studioImages: StudioImage[], defaultUrl) => {
              setImageCount(studioImages.length);
              setPreviewImageUrl(defaultUrl);
            }}
          />
        )}
        duplicateLookup={async (name) => {
          if (!sellerId) return [];
          try {
            const response = await fetch(`/api/admin/products/duplicates?sellerId=${encodeURIComponent(sellerId)}&name=${encodeURIComponent(name)}`, { cache: "no-store" });
            if (!response.ok) return [];
            const payload = await response.json();
            return (payload.duplicates ?? []) as DuplicateMatch[];
          } catch {
            return [];
          }
        }}
      />
    </div>
  );
}
