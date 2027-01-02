"use client";

import { useCallback, useEffect, useState } from "react";
import { confirmAction } from "@/components/confirm-dialog";
import { ImagePlus, RefreshCw, Trash2, Upload } from "lucide-react";
import { prepareImageBlob } from "@/lib/prepare-image";
import { toast } from "@/components/toast";

type ImageRecord = {
  id: string;
  publicUrl: string;
  altText: string;
  colorName: string | null;
  isPrimary: boolean;
};
type Variant = { colorName: string; colorHex: string; sku: string };

/**
 * Upload pictures inside the product form. Every photo is tied to one colour
 * (and therefore its SKU) and is visible at once — Admin does not review
 * product media. The first picture becomes the default picture everywhere.
 */
export function SellerProductImages({ productId, embedded = false }: { productId: string; embedded?: boolean }) {
  const [images, setImages] = useState<ImageRecord[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState("");
  const [colorName, setColorName] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyImage, setBusyImage] = useState("");
  const [error, setError] = useState("");

  const colours = Array.from(new Map(variants.map((variant) => [variant.colorName, variant])).values());

  const load = useCallback(async () => {
    const response = await fetch(`/api/seller/products/${productId}/images/list`, { cache: "no-store" });
    if (response.status === 401) { window.location.assign("/seller/login"); return; }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Unable to load images.");
    setImages((payload.images ?? []) as ImageRecord[]);
    const detail = await fetch(`/api/seller/products/${productId}`, { cache: "no-store" });
    if (detail.ok) {
      const product = await detail.json();
      const rows = (product.product?.variants ?? []) as Variant[];
      setVariants(rows);
      setColorName((current) => current || rows[0]?.colorName || "");
    }
  }, [productId]);

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load images."))
      .finally(() => setLoading(false));
  }, [load]);

  async function upload() {
    if (!file) { setError("Choose an image first."); return; }
    if (!altText.trim()) { setError("Add short alt text (what the picture shows)."); return; }
    if (colours.length > 0 && !colorName) { setError("Pick the colour this picture shows."); return; }
    if (file.size > 10 * 1024 * 1024) { setError("Use an image up to 10 MB."); return; }
    setUploading(true); setError("");
    try {
      const prepared = await prepareImageBlob(file);

      const start = await fetch(`/api/seller/products/${productId}/images/upload`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ contentType: prepared.contentType, sizeBytes: prepared.sizeBytes, altText: altText.trim() }),
      });
      const session = await start.json();
      if (!start.ok) throw new Error(session.message || "Unable to start image upload.");

      if (session.mode === "direct") {
        const params = new URLSearchParams({ altText: altText.trim() });
        if (colorName) params.set("colorName", colorName);
        const direct = await fetch(`/api/seller/products/${productId}/images/direct/stream?${params.toString()}`, {
          method: "POST",
          headers: { "Content-Type": prepared.contentType },
          body: prepared.blob,
        });
        const result = await direct.json().catch(() => ({}));
        if (!direct.ok) throw new Error(result.message || "Unable to store the image.");
        toast(result.message ?? "Picture added");
      } else {
        const uploaded = await fetch(session.uploadUrl, { method: "PUT", headers: { "Content-Type": prepared.contentType }, body: prepared.blob });
        if (!uploaded.ok) throw new Error("Object storage rejected the upload. Check the S3 CORS configuration.");
        const complete = await fetch(`/api/seller/products/${productId}/images/complete`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ storageKey: session.storageKey, contentType: prepared.contentType, sizeBytes: prepared.sizeBytes, altText: altText.trim(), ...(colorName ? { colorName } : {}) }),
        });
        const result = await complete.json();
        if (!complete.ok) throw new Error(result.message || "Unable to store the image.");
        toast(result.message ?? "Picture added");
      }

      setFile(null); setAltText("");
      const input = document.getElementById(`product-image-file-${productId}`) as HTMLInputElement | null;
      if (input) input.value = "";
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Image upload failed.");
    } finally { setUploading(false); }
  }

  async function makePrimary(imageId: string) {
    setBusyImage(imageId);
    setError("");
    try {
      const response = await fetch(`/api/seller/products/${productId}/images/${encodeURIComponent(imageId)}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "primary" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to set the default picture.");
      if (Array.isArray(payload.images)) setImages(payload.images as ImageRecord[]);
      toast(payload.message ?? "Default picture updated");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to set the default picture.");
    } finally { setBusyImage(""); }
  }

  async function remove(imageId: string) {
    if (!(await confirmAction({ title: "Remove this picture?", message: "It will be removed from the product.", confirmLabel: "Remove picture", danger: true }))) return;
    setBusyImage(imageId);
    setError("");
    try {
      const response = await fetch(`/api/seller/products/${productId}/images/${encodeURIComponent(imageId)}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to remove the picture.");
      if (Array.isArray(payload.images)) setImages(payload.images as ImageRecord[]);
      else setImages((current) => current.filter((image) => image.id !== imageId));
      toast(payload.message ?? "Picture removed");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to remove the picture.");
    } finally { setBusyImage(""); }
  }

  const groups = [
    ...colours.map((colour) => ({ key: colour.colorName, label: colour.colorName, rows: images.filter((image) => image.colorName === colour.colorName) })),
    { key: "__general", label: "Not tied to a colour", rows: images.filter((image) => !image.colorName) },
  ].filter((group) => group.rows.length > 0 || colours.some((colour) => colour.colorName === group.key));

  return (
    <section className={embedded ? "rounded-[4px] border border-[#EFF1F6] bg-white p-4 sm:p-5" : "mt-6 rounded-[4px] border border-[#EFF1F6] bg-white p-5"}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-[#33384A]"><ImagePlus size={15} className="text-[#D2406B]" aria-hidden /> Pictures by colour</h2>
          <p className="mt-1 max-w-xl text-[11.5px] leading-5 text-[#7C8291]">
            Upload each colour&apos;s photos and pick that colour (its SKU). Pictures are live at once — no Admin approval.
            The first picture is the default picture across the shop.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#EFF1F6] px-2.5 text-[11px] font-bold text-[#6E7484]"><RefreshCw size={12} aria-hidden /> Refresh</button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.1fr_1.1fr_1fr_auto] lg:items-end">
        <label className="block text-[10px] font-bold uppercase tracking-[.08em] text-[#9AA0AE]">
          Image
          <input id={`product-image-file-${productId}`} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-1 block w-full text-[11px] file:mr-2 file:rounded-lg file:border-0 file:bg-[#FFF3F7] file:px-3 file:py-2 file:text-[11px] file:font-bold file:text-[#C2456B]" />
        </label>
        <label className="block text-[10px] font-bold uppercase tracking-[.08em] text-[#9AA0AE]">
          Colour / SKU
          <select value={colorName} onChange={(event) => setColorName(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#ECEFF4] bg-[#FCFCFD] px-2.5 text-[12.5px] text-[#2F3442] outline-none focus:border-[#FFB7C9]">
            {colours.length === 0 ? <option value="">No colours on this product</option> : null}
            {colours.map((colour) => <option key={colour.colorName} value={colour.colorName}>{colour.colorName} · {colour.sku}</option>)}
          </select>
        </label>
        <label className="block text-[10px] font-bold uppercase tracking-[.08em] text-[#9AA0AE]">
          Alt text
          <input value={altText} onChange={(event) => setAltText(event.target.value)} maxLength={180} placeholder="Front view, black" className="mt-1 h-10 w-full rounded-xl border border-[#ECEFF4] bg-[#FCFCFD] px-2.5 text-[12.5px] text-[#2F3442] outline-none focus:border-[#FFB7C9]" />
        </label>
        <button type="button" disabled={uploading || !file} onClick={() => void upload()} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#FF5C86] px-4 text-[11.5px] font-bold text-white disabled:opacity-50">
          <Upload size={13} aria-hidden /> {uploading ? "Uploading…" : "Upload"}
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">{error}</p> : null}

      {loading ? <p className="py-8 text-center text-[12px] text-[#7C8291]">Loading pictures…</p> : images.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-[#E5E8EF] p-6 text-center text-[11.5px] text-[#7C8291]">No picture yet. Add one for each colour.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {groups.map((group) => (
            <div key={group.key}>
              <p className="text-[10.5px] font-bold uppercase tracking-[.08em] text-[#8C92A0]">{group.label} <span className="font-semibold normal-case text-[#A9AEBA]">({group.rows.length})</span></p>
              <div className="mt-2 grid gap-2.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {group.rows.map((image) => (
                  <figure key={image.id} className="overflow-hidden rounded-xl border border-[#EFF1F6] bg-white">
                    <div className="relative aspect-[4/3] bg-[#F7F8FA]">
                      <img src={image.publicUrl} alt={image.altText} className="h-full w-full object-cover" />
                      {image.isPrimary ? <span className="absolute left-1.5 top-1.5 rounded-full bg-white/95 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-[#2E7D5B]">Default</span> : null}
                    </div>
                    <figcaption className="flex items-center justify-between gap-1.5 px-2 py-1.5">
                      <span className="truncate text-[10.5px] text-[#7C8291]">{image.altText}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {!image.isPrimary && (
                          <button type="button" disabled={busyImage === image.id} onClick={() => void makePrimary(image.id)} className="rounded px-1.5 py-0.5 text-[9.5px] font-bold text-[#2E7D5B] hover:bg-[#EFF7F2] disabled:opacity-40">Set default</button>
                        )}
                        <button type="button" disabled={busyImage === image.id} aria-label={`Remove ${image.altText}`} title="Remove picture" onClick={() => void remove(image.id)} className="rounded p-1 text-[#B4534F] hover:bg-rose-50 disabled:opacity-40"><Trash2 size={12} aria-hidden /></button>
                      </span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
