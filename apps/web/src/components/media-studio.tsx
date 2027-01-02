"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { confirmAction } from "@/components/confirm-dialog";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Images,
  Crop,
  LoaderCircle,
  Palette,
  Pencil,
  RefreshCw,
  RotateCw,
  Star,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { prepareImageBlob } from "@/lib/prepare-image";
import { toast } from "@/components/toast";

export type StudioImage = {
  id: string;
  publicUrl: string;
  altText: string;
  colorName: string | null;
  isPrimary: boolean;
  sortOrder: number;
};

type MediaStudioProps = {
  /** Which authenticated console owns this uploader. */
  scope: "seller" | "admin";
  /** Saved product id. Omit to upload before the draft is saved. */
  productId?: string | null;
  /** Workspace token for draft-first uploads (required when productId is absent). */
  token?: string;
  colours: Array<{ name: string; hex?: string }>;
  videoUrl: string;
  onVideoUrlChange: (value: string) => void;
  onChange?: (images: StudioImage[], defaultUrl: string | null) => void;
  embedded?: boolean;
};

type Tab = "gallery" | "colour" | "video";

const MAX_IMAGES = 20;

function safeAlt(file: File) {
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return (base || "Product photo").slice(0, 180);
}

/**
 * Media Studio: direct upload from the product form (draft not required),
 * default picture, colour galleries, reordering and alt-text editing.
 * Every picture uploaded before the draft save is staged under a workspace
 * token and moves onto the product when the draft is created.
 */
export function MediaStudio({
  scope,
  productId,
  token,
  colours,
  videoUrl,
  onVideoUrlChange,
  onChange,
  embedded = false,
}: MediaStudioProps) {
  const [tab, setTab] = useState<Tab>("gallery");
  const [images, setImages] = useState<StudioImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState("");
  const [busyImage, setBusyImage] = useState("");
  const [croppingImage, setCroppingImage] = useState<StudioImage | null>(null);
  const [altText, setAltText] = useState("");
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [selectedColour, setSelectedColour] = useState("");
  const [editingAltId, setEditingAltId] = useState("");
  const [altDraft, setAltDraft] = useState("");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const base = productId ? `/api/${scope}/products/${productId}/images` : `/api/${scope}/product-media`;
  const streamUrl = productId ? `${base}/direct/stream` : `${base}/direct/stream`;
  const itemUrl = (id: string) => (productId ? `${base}/${encodeURIComponent(id)}` : `/api/${scope}/product-media/${encodeURIComponent(id)}`);

  useEffect(() => {
    if (!selectedColour || !colours.some((colour) => colour.name === selectedColour)) {
      setSelectedColour(colours[0]?.name ?? "");
    }
  }, [colours, selectedColour]);

  useEffect(() => {
    onChangeRef.current?.(images, images.find((image) => image.isPrimary)?.publicUrl ?? images[0]?.publicUrl ?? null);
  }, [images]);

  const load = useCallback(async () => {
    if (!productId && !token) return;
    const url = productId ? `${base}/list` : `${base}?token=${encodeURIComponent(token ?? "")}`;
    const response = await fetch(url, { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign(scope === "admin" ? "/admin/login" : "/seller/login");
      return;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to load pictures.");
    setImages((payload.images ?? []) as StudioImage[]);
  }, [base, productId, scope, token]);

  useEffect(() => {
    void load()
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load pictures."))
      .finally(() => setLoading(false));
  }, [load]);

  async function postBlob(prepared: { blob: Blob; contentType: string; sizeBytes: number }, alt: string, colorName?: string | null) {
    const params = new URLSearchParams({ altText: alt.slice(0, 180) });
    if (colorName) params.set("colorName", colorName);
    if (!productId) params.set("token", token ?? "");
    const response = await fetch(`${streamUrl}?${params.toString()}`, {
      method: "POST",
      headers: { "Content-Type": prepared.contentType },
      body: prepared.blob,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Unable to store the picture.");
    return payload.image as StudioImage;
  }

  async function uploadFiles(fileList: File[], colorName?: string | null) {
    const files = fileList.filter(Boolean);
    if (!files.length) return;
    if (images.length + files.length > MAX_IMAGES) {
      setError(`A product can have at most ${MAX_IMAGES} pictures.`);
      return;
    }
    setError("");
    for (const [index, file] of files.entries()) {
      setUploading(`Uploading ${index + 1} of ${files.length}…`);
      try {
        const prepared = await prepareImageBlob(file);
        const alt = altText.trim() ? altText.trim() : safeAlt(file);
        await postBlob(prepared, alt, colorName);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Image upload failed.");
        break;
      }
    }
    setUploading("");
    setAltText("");
    try {
      await load();
      toast(files.length === 1 ? "Picture added" : "Pictures added");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Uploaded, but the list could not be refreshed.");
    }
  }

  async function patchImage(imageId: string, body: Record<string, unknown>) {
    setBusyImage(imageId);
    setError("");
    try {
      const response = await fetch(itemUrl(imageId), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to update the picture.");
      if (Array.isArray(payload.images)) setImages(payload.images as StudioImage[]);
      else await load();
      if (payload.message) toast(payload.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update the picture.");
    } finally {
      setBusyImage("");
    }
  }

  async function removeImage(imageId: string) {
    if (!(await confirmAction({ title: "Remove this picture?", message: "It will be removed from the product.", confirmLabel: "Remove picture", danger: true }))) return;
    setBusyImage(imageId);
    setError("");
    try {
      const response = await fetch(itemUrl(imageId), { method: "DELETE" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Unable to remove the picture.");
      if (Array.isArray(payload.images)) setImages(payload.images as StudioImage[]);
      else await load();
      toast(payload.message ?? "Picture removed");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to remove the picture.");
    } finally {
      setBusyImage("");
    }
  }

  /** Uploads a new file with the old picture's colour, makes it default if needed, then removes the old one. */
  async function replaceImage(image: StudioImage, file: File) {
    setBusyImage(image.id);
    setError("");
    try {
      const prepared = await prepareImageBlob(file);
      const uploaded = await postBlob(prepared, image.altText || safeAlt(file), image.colorName);
      if (image.isPrimary && uploaded?.id) {
        await fetch(itemUrl(uploaded.id), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "primary" }),
        });
      }
      await fetch(itemUrl(image.id), { method: "DELETE" });
      await load();
      toast("Picture replaced");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Replace failed.");
    } finally {
      setBusyImage("");
    }
  }

  async function rotateImage(image: StudioImage) {
    setBusyImage(image.id);
    setError("");
    try {
      const response = await fetch(image.publicUrl, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not read the stored picture.");
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.height;
      canvas.height = bitmap.width;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot rotate images.");
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(Math.PI / 2);
      context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Could not rotate the picture."))), "image/jpeg", 0.9);
      });
      const uploaded = await postBlob({ blob, contentType: "image/jpeg", sizeBytes: blob.size }, image.altText, image.colorName);
      if (image.isPrimary && uploaded?.id) {
        await fetch(itemUrl(uploaded.id), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "primary" }),
        });
      }
      await fetch(itemUrl(image.id), { method: "DELETE" });
      await load();
      toast("Picture rotated");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Rotate failed.");
    } finally {
      setBusyImage("");
    }
  }

  async function cropImage(image: StudioImage, ratio: number) {
    setBusyImage(image.id);
    setError("");
    try {
      const response = await fetch(image.publicUrl, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not read the stored picture.");
      const bitmap = await createImageBitmap(await response.blob());
      const srcW = bitmap.width;
      const srcH = bitmap.height;
      let cropW = srcW;
      let cropH = srcH;
      if (ratio > 0) {
        const srcRatio = srcW / srcH;
        if (srcRatio > ratio) {
          cropW = Math.round(srcH * ratio);
          cropH = srcH;
        } else {
          cropW = srcW;
          cropH = Math.round(srcW / ratio);
        }
      }
      const sx = Math.round((srcW - cropW) / 2);
      const sy = Math.round((srcH - cropH) / 2);
      const canvas = document.createElement("canvas");
      canvas.width = cropW;
      canvas.height = cropH;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot crop images.");
      context.drawImage(bitmap, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Could not crop the picture."))), "image/jpeg", 0.9);
      });
      const uploaded = await postBlob({ blob, contentType: "image/jpeg", sizeBytes: blob.size }, image.altText, image.colorName);
      if (image.isPrimary && uploaded?.id) {
        await fetch(itemUrl(uploaded.id), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "primary" }),
        });
      }
      await fetch(itemUrl(image.id), { method: "DELETE" });
      await load();
      toast("Picture cropped");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Crop failed.");
    } finally {
      setBusyImage("");
      setCroppingImage(null);
    }
  }

  function colourCount(name: string) {
    return images.filter((image) => (image.colorName ?? "").toLowerCase() === name.toLowerCase()).length;
  }

  const tabs: Array<{ id: Tab; label: string; hint: string; icon: React.ReactNode }> = [
    { id: "gallery", label: "Main & Gallery", hint: "Product pictures", icon: <Images size={14} aria-hidden /> },
    { id: "colour", label: "Colour Images", hint: "Colour-specific", icon: <Palette size={14} aria-hidden /> },
    { id: "video", label: "Video", hint: "Product video", icon: <Video size={14} aria-hidden /> },
  ];

  const uploadTargetColour = tab === "colour" ? selectedColour : "";
  const showUploader = tab !== "video";

  return (
    <section className={embedded ? "rounded-[4px] border border-[var(--color-border)] bg-white p-4" : "rounded-[4px] border border-[var(--color-border)] bg-white p-4 sm:p-5"}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-extrabold text-[var(--color-text-main)]">Media Studio</h3>
          <p className="mt-0.5 text-[11px] leading-5 text-[var(--color-text-sub)]">Upload and organize all product pictures. You can upload straight away — no draft save needed.</p>
        </div>
        <button type="button" onClick={() => void load().catch(() => undefined)} className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[var(--color-border)] px-2.5 text-[10.5px] font-bold uppercase tracking-[.04em] text-[var(--color-text-sub)]">
          <RefreshCw size={12} aria-hidden /> Refresh
        </button>
      </div>

      <div role="tablist" aria-label="Media Studio sections" className="soft-scrollbar mt-4 flex gap-1.5 overflow-x-auto pb-1">
        {tabs.map((item) => {
          const active = tab === item.id;
          const count = item.id === "gallery" ? images.length : item.id === "colour" ? colours.length : 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border px-3 py-2 text-left text-[11px] font-bold transition ${
                active
                  ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-primary)] text-white"
                  : "border-[var(--color-border)] bg-white text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)]"
              }`}
            >
              {item.icon}
              <span>
                {item.label}
                {count > 0 ? <span className={`ml-1 text-[9.5px] ${active ? "text-white/80" : "text-[var(--color-text-muted)]"}`}>{count}</span> : null}
                <span className={`block text-[9px] font-semibold ${active ? "text-white/80" : "text-[var(--color-text-muted)]"}`}>{item.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      {error ? <p role="alert" className="mt-3 rounded-[4px] bg-rose-50 px-3 py-2 text-[11.5px] text-rose-700">{error}</p> : null}

      {tab === "video" ? (
        <div className="mt-4 grid gap-3 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-4">
          <label className="field-label">
            Product video URL
            <input value={videoUrl} onChange={(event) => onVideoUrlChange(event.target.value)} maxLength={500} placeholder="https://…/product-demo.mp4" className="field-input" />
            <span className="field-hint">Optional direct video link. It saves with the product.</span>
          </label>
          {videoUrl.trim() && !/^https?:\/\//i.test(videoUrl.trim()) ? (
            <p role="alert" className="text-[11px] font-semibold text-[#B23B1F]">Product video URL must start with http:// or https://.</p>
          ) : null}
        </div>
      ) : null}

      {showUploader ? (
        <div className="mt-4 grid gap-3">
          {tab === "colour" ? (
            colours.length ? (
              <div className="flex flex-wrap gap-1.5">
                {colours.map((colour) => {
                  const active = selectedColour === colour.name;
                  const count = colourCount(colour.name);
                  return (
                    <button
                      key={colour.name}
                      type="button"
                      onClick={() => setSelectedColour(colour.name)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        active ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-tint)] text-[var(--color-brand-hover)]" : "border-[var(--color-border)] bg-white text-[var(--color-text-sub)]"
                      }`}
                    >
                      {colour.hex ? <span className="h-3 w-3 rounded-full border border-black/10" style={{ backgroundColor: colour.hex }} aria-hidden /> : null}
                      {colour.name}
                      <span className="text-[9.5px] font-semibold text-[var(--color-text-muted)]">{count === 0 ? "No images" : `${count} Image${count === 1 ? "" : "s"}`}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-[4px] border border-dashed border-[var(--color-border-dark)] bg-[var(--color-bg-subtle)] p-3 text-[11.5px] text-[var(--color-text-sub)]">
                Add colours in the Variants section first. Then upload pictures for each colour here.
              </p>
            )
          ) : null}

          {tab === "colour" && !colours.length ? null : (
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragOver(false);
                void uploadFiles(Array.from(event.dataTransfer.files), uploadTargetColour);
              }}
              className={`rounded-[4px] border-2 border-dashed p-4 text-center transition ${
                dragOver ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-tint)]" : "border-[var(--color-border-dark)] bg-[var(--color-bg-subtle)]"
              }`}
            >
              <ImagePlus size={22} className="mx-auto text-[var(--color-text-muted)]" aria-hidden />
              <p className="mt-2 text-[12px] font-extrabold text-[var(--color-text-main)]">
                {tab === "colour" && selectedColour ? `Upload ${selectedColour} colour images` : "Upload Product Pictures"}
              </p>
              <p className="mt-0.5 text-[10.5px] text-[var(--color-text-sub)]">Drag &amp; drop images here, or browse. You can upload multiple pictures at once.</p>
              <p className="mt-1 text-[9.5px] uppercase tracking-[.08em] text-[var(--color-text-muted)]">JPG · JPEG · PNG · WebP · AVIF · up to {MAX_IMAGES} pictures</p>
              <div className="mt-3 flex flex-col items-stretch justify-center gap-2 sm:flex-row sm:items-center">
                <label className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[4px] bg-[var(--color-brand-primary)] px-4 text-[11px] font-bold uppercase tracking-[.05em] text-white transition hover:bg-[var(--color-brand-hover)]">
                  <Upload size={13} className="mr-1.5" aria-hidden />
                  {uploading ? "Uploading…" : tab === "colour" && selectedColour ? `Upload for ${selectedColour}` : "Browse Images"}
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    disabled={Boolean(uploading)}
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      event.target.value = "";
                      void uploadFiles(files, uploadTargetColour);
                    }}
                    className="sr-only"
                  />
                </label>
                <input
                  value={altText}
                  onChange={(event) => setAltText(event.target.value)}
                  maxLength={180}
                  placeholder="Alt text (optional — file name is used if blank)"
                  aria-label="Alt text for new pictures"
                  className="h-10 w-full rounded-[4px] border border-[var(--color-border-dark)] bg-white px-3 text-[12px] text-[var(--color-text-main)] outline-none focus:border-[var(--color-brand-primary)] sm:max-w-xs"
                />
              </div>
              {uploading ? (
                <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-text-sub)]">
                  <LoaderCircle size={13} className="animate-spin" aria-hidden /> {uploading}
                </p>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {tab !== "video" ? (
        loading ? (
          <p className="py-8 text-center text-[12px] text-[var(--color-text-sub)]">Loading pictures…</p>
        ) : images.length === 0 ? (
          <p className="mt-4 rounded-[4px] border border-dashed border-[var(--color-border-dark)] p-6 text-center text-[11.5px] leading-5 text-[var(--color-text-sub)]">
            No image yet. The first valid picture becomes the default picture across the shop.
          </p>
        ) : tab === "colour" ? (
          colours.length ? (
            <div className="mt-4 grid gap-4">
              {colours.map((colour) => {
                const rows = images.filter((image) => (image.colorName ?? "").toLowerCase() === colour.name.toLowerCase());
                const active = selectedColour === colour.name;
                return (
                  <div key={colour.name} className={`rounded-[4px] border p-3 ${active ? "border-[var(--color-brand-primary)] bg-[var(--color-brand-tint)]/40" : "border-[var(--color-border)]"}`}>
                    <button type="button" onClick={() => setSelectedColour(colour.name)} className="flex w-full items-center justify-between gap-2 text-left">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-[var(--color-text-main)]">
                        {colour.hex ? <span className="h-3.5 w-3.5 rounded-full border border-black/10" style={{ backgroundColor: colour.hex }} aria-hidden /> : null}
                        {colour.name}
                      </span>
                      <span className={`text-[10px] font-bold uppercase tracking-[.05em] ${rows.length ? "text-[var(--color-success)]" : "text-[#B33E00]"}`}>
                        {rows.length ? `${rows.length} Image${rows.length === 1 ? "" : "s"}` : "Images needed"}
                      </span>
                    </button>
                    {rows.length ? (
                      <ImageGrid images={rows} allImages={images} colours={colours} busyImage={busyImage} onSetDefault={(id) => void patchImage(id, { action: "primary" })} onMove={(id, direction) => void patchImage(id, { action: "move", direction })} onColour={(id, colorName) => void patchImage(id, { action: "colour", colorName: colorName || null })} onDelete={(id) => void removeImage(id)} onReplace={(image, file) => void replaceImage(image, file)} onRotate={(image) => void rotateImage(image)} onCrop={(image) => setCroppingImage(image)} onEditAlt={(image) => { setEditingAltId(image.id); setAltDraft(image.altText); }} />
                    ) : (
                      <p className="mt-2 rounded-[4px] border border-dashed border-[var(--color-border-dark)] bg-white p-3 text-center text-[10.5px] text-[var(--color-text-sub)]">
                        No {colour.name} pictures yet. Select this colour above and upload, or assign a gallery picture to it.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-4 rounded-[4px] border border-dashed border-[var(--color-border-dark)] p-5 text-center text-[11.5px] text-[var(--color-text-sub)]">
              No colour variants yet. Add colours in the Variants section, then come back here.
            </p>
          )
        ) : (
          <div className="mt-4">
            <ImageGrid images={images} allImages={images} colours={colours} busyImage={busyImage} onSetDefault={(id) => void patchImage(id, { action: "primary" })} onMove={(id, direction) => void patchImage(id, { action: "move", direction })} onColour={(id, colorName) => void patchImage(id, { action: "colour", colorName: colorName || null })} onDelete={(id) => void removeImage(id)} onReplace={(image, file) => void replaceImage(image, file)} onRotate={(image) => void rotateImage(image)} onCrop={(image) => setCroppingImage(image)} onEditAlt={(image) => { setEditingAltId(image.id); setAltDraft(image.altText); }} />
          </div>
        )
      ) : null}

      {editingAltId ? (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
          <label className="field-label min-w-[200px] flex-1">
            Alt text (SEO)
            <input value={altDraft} onChange={(event) => setAltDraft(event.target.value)} maxLength={180} className="field-input" />
          </label>
          <button
            type="button"
            onClick={() => {
              if (!altDraft.trim()) {
                setError("Alt text is required.");
                return;
              }
              const id = editingAltId;
              setEditingAltId("");
              void patchImage(id, { action: "alt", altText: altDraft.trim() });
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-[var(--color-brand-primary)] px-4 text-[11px] font-bold uppercase tracking-[.05em] text-white"
          >
            <Check size={13} aria-hidden /> Save alt text
          </button>
          <button type="button" onClick={() => setEditingAltId("")} className="inline-flex h-10 items-center gap-1.5 rounded-[4px] border border-[var(--color-border-dark)] px-3 text-[11px] font-bold uppercase tracking-[.05em] text-[var(--color-text-sub)]">
            <X size={13} aria-hidden /> Cancel
          </button>
        </div>
      ) : null}

      {croppingImage ? (
        <div className="mt-3 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
          <p className="text-[11px] font-bold uppercase tracking-[.05em] text-[var(--color-text-main)]">Crop picture</p>
          <p className="mt-1 text-[10.5px] text-[var(--color-text-sub)]">Choose an aspect ratio. The centre of the picture is kept.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[
              { label: "1:1", value: 1 },
              { label: "4:3", value: 4 / 3 },
              { label: "16:9", value: 16 / 9 },
              { label: "3:4", value: 3 / 4 },
              { label: "9:16", value: 9 / 16 },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                disabled={busyImage === croppingImage.id}
                onClick={() => void cropImage(croppingImage, option.value)}
                className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[var(--color-border-dark)] bg-white px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[var(--color-text-main)] hover:border-[var(--color-brand-primary)] disabled:opacity-40"
              >
                {option.label}
              </button>
            ))}
            <button type="button" onClick={() => setCroppingImage(null)} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[var(--color-border)] px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-[var(--color-text-sub)]">
              <X size={12} aria-hidden /> Cancel
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ImageGrid({
  images,
  allImages,
  colours,
  busyImage,
  onSetDefault,
  onMove,
  onColour,
  onDelete,
  onReplace,
  onRotate,
  onCrop,
  onEditAlt,
}: {
  images: StudioImage[];
  allImages: StudioImage[];
  colours: Array<{ name: string; hex?: string }>;
  busyImage: string;
  onSetDefault: (id: string) => void;
  onMove: (id: string, direction: "up" | "down") => void;
  onColour: (id: string, colorName: string) => void;
  onDelete: (id: string) => void;
  onReplace: (image: StudioImage, file: File) => void;
  onRotate: (image: StudioImage) => void;
  onCrop: (image: StudioImage) => void;
  onEditAlt: (image: StudioImage) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {images.map((image) => {
        const globalIndex = allImages.findIndex((row) => row.id === image.id);
        const busy = busyImage === image.id;
        return (
          <figure key={image.id} className={`overflow-hidden rounded-[4px] border bg-white ${image.isPrimary ? "border-[var(--color-brand-primary)]" : "border-[var(--color-border)]"}`}>
            <div className="relative aspect-[4/3] bg-[var(--color-bg-subtle)]">
              <img src={image.publicUrl} alt={image.altText} className="h-full w-full object-cover" />
              {image.isPrimary ? (
                <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--color-brand-primary)] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[.05em] text-white">
                  <Star size={9} aria-hidden /> Default
                </span>
              ) : null}
              {busy ? (
                <span className="absolute inset-0 grid place-items-center bg-white/70">
                  <LoaderCircle size={18} className="animate-spin text-[var(--color-brand-primary)]" aria-hidden />
                </span>
              ) : null}
            </div>
            <figcaption className="grid gap-2 px-2.5 py-2">
              <p className="truncate text-[10.5px] text-[var(--color-text-sub)]" title={image.altText}>{image.altText}</p>
              <div className="flex flex-wrap items-center gap-1">
                {!image.isPrimary ? (
                  <button type="button" disabled={busy} onClick={() => onSetDefault(image.id)} title="Set as Default" className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--color-border)] px-1.5 py-1 text-[9.5px] font-bold uppercase tracking-[.03em] text-[var(--color-success)] hover:border-[var(--color-success)] disabled:opacity-40">
                    <Star size={10} aria-hidden /> Set as Default
                  </button>
                ) : null}
                <button type="button" disabled={busy} onClick={() => onEditAlt(image)} title="Edit alt text" className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--color-border)] px-1.5 py-1 text-[9.5px] font-bold uppercase tracking-[.03em] text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)] disabled:opacity-40">
                  <Pencil size={10} aria-hidden /> Alt text
                </button>
                <button type="button" disabled={busy || globalIndex <= 0} onClick={() => onMove(image.id, "up")} title="Move earlier" aria-label={`Move ${image.altText} earlier`} className="grid h-6 w-6 place-items-center rounded-[4px] border border-[var(--color-border)] text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)] disabled:opacity-30">
                  <ArrowLeft size={11} aria-hidden />
                </button>
                <button type="button" disabled={busy || globalIndex < 0 || globalIndex >= allImages.length - 1} onClick={() => onMove(image.id, "down")} title="Move later" aria-label={`Move ${image.altText} later`} className="grid h-6 w-6 place-items-center rounded-[4px] border border-[var(--color-border)] text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)] disabled:opacity-30">
                  <ArrowRight size={11} aria-hidden />
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-[var(--color-border)] px-1.5 py-1 text-[9.5px] font-bold uppercase tracking-[.03em] text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)]">
                  <RotateCw size={10} aria-hidden /> Replace
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onReplace(image, file); }} />
                </label>
                <button type="button" disabled={busy} onClick={() => onRotate(image)} title="Rotate 90°" className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--color-border)] px-1.5 py-1 text-[9.5px] font-bold uppercase tracking-[.03em] text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)] disabled:opacity-40">
                  <RotateCw size={10} aria-hidden /> Rotate
                </button>
                <button type="button" disabled={busy} onClick={() => onCrop(image)} title="Crop" className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--color-border)] px-1.5 py-1 text-[9.5px] font-bold uppercase tracking-[.03em] text-[var(--color-text-sub)] hover:border-[var(--color-border-dark)] disabled:opacity-40">
                  <Crop size={10} aria-hidden /> Crop
                </button>
                <button type="button" disabled={busy} onClick={() => onDelete(image.id)} title="Delete picture" aria-label={`Delete ${image.altText}`} className="grid h-6 w-6 place-items-center rounded-[4px] border border-[var(--color-border)] text-[#B4534F] hover:border-rose-300 hover:bg-rose-50 disabled:opacity-40">
                  <Trash2 size={11} aria-hidden />
                </button>
              </div>
              <label className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-[.04em] text-[var(--color-text-muted)]">
                <Palette size={10} aria-hidden />
                <select
                  value={image.colorName ?? ""}
                  disabled={busy}
                  onChange={(event) => onColour(image.id, event.target.value)}
                  aria-label={`Colour gallery for ${image.altText}`}
                  className="h-7 min-w-0 flex-1 rounded-[4px] border border-[var(--color-border)] bg-white px-1.5 text-[10.5px] font-semibold normal-case tracking-normal text-[var(--color-text-main)] outline-none focus:border-[var(--color-brand-primary)]"
                >
                  <option value="">General gallery</option>
                  {colours.map((colour) => (
                    <option key={colour.name} value={colour.name}>{colour.name}</option>
                  ))}
                  {image.colorName && !colours.some((colour) => colour.name.toLowerCase() === (image.colorName ?? "").toLowerCase()) ? (
                    <option value={image.colorName}>{image.colorName}</option>
                  ) : null}
                </select>
              </label>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
