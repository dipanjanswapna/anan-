"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, Clock3, ImageIcon, RotateCcw, Send } from "lucide-react";
import { formatDateTime, prettyStatus } from "@/lib/format";
import { ProductBuilder, type BuilderCategory, type BuilderProduct, type DuplicateMatch, type DuplicateWarning, type ProductPayload } from "@/components/product-builder";
import { duplicateWarningText, parseDuplicateWarning } from "@/lib/product-studio";
import { emptyPreOrderDraft, PreOrderQuickSetup, preOrderSettingsPayload, type PreOrderDraft } from "@/components/preorder-quick-setup";
import { MediaStudio, type StudioImage } from "@/components/media-studio";
import { ProductVersions } from "@/components/product-versions";
import { toast } from "@/components/toast";

type ProductStatus = "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "CHANGES_REQUESTED" | "REJECTED" | "ARCHIVED" | "SUSPENDED";
type ChangeLog = { id: string; actorRole: string; action: string; summary: string; createdAt: string };
type SellerProduct = Omit<BuilderProduct, "categoryId"> & {
  slug: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  category: { id: string; nameEn: string };
  images: { id: string; url: string | null; altText: string; status: string; isPrimary: boolean }[];
  _count: { images: number };
  status: ProductStatus;
};

const statusStyles: Record<ProductStatus, string> = {
  DRAFT: "bg-[#F5F5F6] text-[#282C3F]",
  PENDING_APPROVAL: "bg-amber-50 text-amber-700",
  APPROVED: "bg-emerald-50 text-emerald-700",
  CHANGES_REQUESTED: "bg-amber-50 text-amber-800",
  REJECTED: "bg-rose-50 text-rose-700",
  SUSPENDED: "bg-rose-50 text-rose-700",
  ARCHIVED: "bg-[#F5F5F6] text-[#5F636E]",
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (response.status === 401) {
    window.location.assign("/seller/login");
    throw new Error("Please sign in as a seller.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

function toBuilderProduct(product: SellerProduct): BuilderProduct {
  return { ...product, categoryId: product.category.id };
}

async function lookupDuplicates(url: string) {
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return [];
    const payload = await response.json();
    return (payload.duplicates ?? []) as DuplicateMatch[];
  } catch {
    return [];
  }
}

export function SellerProductCreateForm({ categories }: { categories: BuilderCategory[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preOrder, setPreOrder] = useState<PreOrderDraft>(emptyPreOrderDraft());
  // Draft-first Media Studio: pictures stage under this token before the draft exists.
  const [mediaToken] = useState(() => `med${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
  const [imageCount, setImageCount] = useState(0);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [reviewHighlights, setReviewHighlights] = useState<Set<string>>(new Set());

  async function create(payload: ProductPayload) {
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/seller/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, mediaToken }),
      });
      if (preOrder.enabled) {
        // The product now exists, so the pre-order settings can attach to it.
        // A settings refusal must not hide the saved draft.
        try {
          await api(`/api/seller/preorders/products/${data.product.id}`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(preOrderSettingsPayload(preOrder)),
          });
        } catch (reason) {
          setError(reason instanceof Error ? `Draft saved, but pre-order was not set up: ${reason.message}` : "Draft saved, but pre-order was not set up.");
        }
      }
      toast("Product saved as draft");
      const duplicateWarning = parseDuplicateWarning(data);
      if (duplicateWarning) toast(duplicateWarningText(duplicateWarning), "info");
      router.push(`/seller/products/${data.product.id as string}`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the product.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1">
      <ProductBuilder
        categories={categories}
        submitLabel="Save draft"
        onSubmit={create}
        busy={busy}
        error={error}
        mediaCount={imageCount}
        previewImageUrl={previewImageUrl}
        mediaSlot={({ colours, videoUrl, setVideoUrl }) => (
          <MediaStudio
            scope="seller"
            token={mediaToken}
            embedded
            colours={colours}
            videoUrl={videoUrl}
            onVideoUrlChange={setVideoUrl}
            onChange={(rows: StudioImage[], defaultUrl) => {
              setImageCount(rows.length);
              setPreviewImageUrl(defaultUrl);
            }}
          />
        )}
        duplicateLookup={(name) => lookupDuplicates(`/api/seller/products/duplicates?name=${encodeURIComponent(name)}`)}
      />
      {busy && <p className="mt-2 text-[11px] text-[#5F636E]">Saving the draft, its pictures and pre-order settings…</p>}
      <PreOrderQuickSetup draft={preOrder} onChange={setPreOrder} />
    </div>
  );
}

export function SellerProductEditor({ productId, categories, created = false }: { productId: string; categories: BuilderCategory[]; created?: boolean }) {
  const router = useRouter();
  const [product, setProduct] = useState<SellerProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lifecycleBusy, setLifecycleBusy] = useState<"submit" | "archive" | "restore" | "">("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState(created ? "Draft created. Add at least one image, then submit it for review." : "");
  const [logs, setLogs] = useState<ChangeLog[]>([]);
  const [versionKey, setVersionKey] = useState(0);
  const [imageCount, setImageCount] = useState(0);
  const [suspensionResponse, setSuspensionResponse] = useState("");
  const [suspensionBusy, setSuspensionBusy] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [reviewHighlights, setReviewHighlights] = useState<Set<string>>(new Set());
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateWarning | null>(null);
  const [validationRequest, setValidationRequest] = useState(0);
  const pendingSubmitRef = useRef(false);

  const loadHistory = async () => {
    const data = await api(`/api/seller/products/${productId}/changelog`);
    setLogs((data.logs ?? []) as ChangeLog[]);
  };

  useEffect(() => {
    void api(`/api/seller/products/${productId}`)
      .then((data) => {
        const loaded = data.product as SellerProduct;
        setProduct(loaded);
        setImageCount(loaded.images.length);
        setPreviewImageUrl(loaded.images.find((image) => image.isPrimary)?.url ?? loaded.images[0]?.url ?? null);
        fetch(`/api/seller/products/${productId}/review-items`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : []))
          .then((payload) => {
            const items = Array.isArray(payload) ? payload : payload?.items ?? [];
            const open = items.filter((i: any) => !i.resolvedAt);
            setReviewHighlights(new Set(open.map((i: any) => String(i.field || "").toLowerCase().replace(/\s+/g, ""))));
          })
          .catch(() => undefined);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load this product."))
      .finally(() => setLoading(false));
    void loadHistory().catch(() => undefined);
    // intentionally: react-hooks rule suppressed
  }, [productId]);

  async function save(payload: ProductPayload) {
    if (!product) return;
    setBusy(true);
    setError("");
    try {
      const data = await api(`/api/seller/products/${product.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      setProduct(data.product as SellerProduct);
      const warning = parseDuplicateWarning(data);
      setDuplicateWarning(warning);
      toast(data.message || "Product saved");
      if (warning) toast(duplicateWarningText(warning), "info");
      setVersionKey((key) => key + 1);
      await loadHistory().catch(() => undefined);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(action: "submit" | "archive" | "restore") {
    if (!product) return;
    setLifecycleBusy(action);
    setError("");
    try {
      const data = await api(`/api/seller/products/${product.id}/${action}`, { method: "POST" });
      setProduct(data.product as SellerProduct);
      toast(data.message || "Product updated");
      if (action === "submit") {
        const warning = parseDuplicateWarning(data);
        setDuplicateWarning(warning);
        if (warning) toast(duplicateWarningText(warning), "info");
      }
      setVersionKey((key) => key + 1);
      await loadHistory().catch(() => undefined);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Action failed.");
    } finally {
      setLifecycleBusy("");
    }
  }

  async function submitSuspensionResponse() {
    if (!product || !suspensionResponse.trim()) return;
    setSuspensionBusy(true);
    setError("");
    try {
      await api(`/api/seller/products/${product.id}/suspension-response`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: suspensionResponse.trim() }),
      });
      toast("Response sent to Admin.");
      setSuspensionResponse("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send response.");
    } finally {
      setSuspensionBusy(false);
    }
  }

  if (loading) return <p className="py-20 text-center text-sm text-[#535766]">Loading product…</p>;
  if (!product) {
    return (
      <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-10 text-center">
        <p className="font-bold text-[#282C3F]">Product unavailable</p>
        <p className="mt-2 text-sm text-rose-700">{error}</p>
        <Link href="/seller/products" className="mt-4 inline-block text-xs font-bold text-brand-700 underline">Back to products</Link>
      </div>
    );
  }

  const canSubmit = product.status === "DRAFT" || product.status === "REJECTED" || product.status === "CHANGES_REQUESTED";
  const locked = product.status === "SUSPENDED";

  return (
    <div className="mt-6 grid gap-5">
      <div className="min-w-0">
        {locked ? (
          <div className="rounded-[4px] border border-rose-200 bg-rose-50 p-5 text-sm leading-6 text-rose-800">
            <p className="font-extrabold">This listing was suspended by ANAN Admin.</p>
            <p className="mt-1 text-xs leading-5">{product.reviewNotes || "Contact seller support to resolve the issue before editing."}</p>
            <div className="mt-3 space-y-2">
              <label className="block text-[11px] font-bold text-rose-900">Your response to Admin
                <textarea value={suspensionResponse} onChange={(e) => setSuspensionResponse(e.target.value)} rows={3} maxLength={1000} className="mt-1 w-full rounded-[4px] border border-rose-200 bg-white p-2 text-[12px] text-[#282C3F]" />
              </label>
              <button disabled={suspensionBusy || !suspensionResponse.trim()} onClick={() => void submitSuspensionResponse()} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
                {suspensionBusy ? "Sending…" : "Send response"}
              </button>
            </div>
          </div>
        ) : (
          <ProductBuilder
            key={product.id + product.status}
            categories={categories}
            product={toBuilderProduct(product)}
            submitLabel="Save changes"
            onSubmit={save}
            busy={busy}
            error={error}
            message={message}
            mediaCount={imageCount}
            reviewHighlights={reviewHighlights}
            previewImageUrl={previewImageUrl ?? product.images.find((image) => image.isPrimary)?.url ?? product.images[0]?.url ?? null}
            mediaSlot={({ colours, videoUrl, setVideoUrl }) => (
              <MediaStudio
                scope="seller"
                productId={product.id}
                embedded
                colours={colours}
                videoUrl={videoUrl}
                onVideoUrlChange={setVideoUrl}
                onChange={(rows) => {
                  setImageCount(rows.length);
                  setPreviewImageUrl(rows.find((image) => image.isPrimary)?.publicUrl ?? rows[0]?.publicUrl ?? null);
                }}
              />
            )}
            duplicateLookup={(name) => lookupDuplicates(`/api/seller/products/duplicates?name=${encodeURIComponent(name)}&excludeId=${product.id}`)}
            duplicateWarning={duplicateWarning}
            validationRequest={validationRequest}
            onValidationResult={(errors) => {
              if (!pendingSubmitRef.current) return;
              pendingSubmitRef.current = false;
              // Invalid: the builder has marked the fields in red and
              // scrolled to the first problem; nothing is sent to Admin.
              if (!errors.length) void lifecycle("submit");
            }}
          />
        )}
        {locked && error && <p role="alert" className="mt-4 rounded-[4px] bg-red-50 p-3 text-xs text-red-700">{error}</p>}
      </div>

      <aside className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#282C3F]">Listing status</h2>
            <span className={`badge ${statusStyles[product.status]}`}>{prettyStatus(product.status)}</span>
          </div>
          <p className="mt-2 text-[11px] leading-5 text-[#535766]">
            {product.status === "DRAFT" && "Only you can see this draft. Add an image, then submit it for Admin review."}
            {product.status === "PENDING_APPROVAL" && "Waiting for Admin review. It is not in the public catalogue yet."}
            {product.status === "APPROVED" && "Live in the public catalogue. Editing details pauses it and sends it back for approval."}
            {product.status === "CHANGES_REQUESTED" && "Admin has reviewed the listing and asked for specific changes. Edit it, then resubmit."}
            {product.status === "REJECTED" && "Admin rejected this listing. Edit it and resubmit if you believe it now meets ANAN policy."}
            {product.status === "SUSPENDED" && "Removed from the catalogue by Admin. Contact support to resolve it."}
            {product.status === "ARCHIVED" && "Archived and hidden from customers. Restore it to continue editing."}
          </p>
          {product.status === "CHANGES_REQUESTED" && product.reviewNotes && (
            <p className="mt-3 rounded-[4px] bg-amber-50 p-3 text-[11px] leading-5 text-amber-900"><strong>Admin requested:</strong> {product.reviewNotes}</p>
          )}
          {product.status === "REJECTED" && product.reviewNotes && (
            <p className="mt-3 rounded-[4px] bg-rose-50 p-3 text-[11px] leading-5 text-rose-700"><strong>Rejection reason:</strong> {product.reviewNotes}</p>
          )}
          <div className="mt-4 space-y-2">
            {canSubmit && (
              <button onClick={() => { setError(""); pendingSubmitRef.current = true; setValidationRequest((n) => n + 1); }} disabled={lifecycleBusy !== ""} className="inline-flex w-full items-center justify-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
                <Send size={14} aria-hidden /> {lifecycleBusy === "submit" ? "Submitting…" : "Submit for review"}
              </button>
            )}
            {product.status !== "ARCHIVED" && product.status !== "PENDING_APPROVAL" && product.status !== "SUSPENDED" && (
              <button onClick={() => void lifecycle("archive")} disabled={lifecycleBusy !== ""} className="inline-flex w-full items-center justify-center gap-2 rounded-[4px] border border-[#EAEAEC] px-4 py-2.5 text-xs font-bold text-[#5F636E] hover:border-rose-200 hover:text-rose-700 disabled:opacity-50">
                <Archive size={14} aria-hidden /> Archive listing
              </button>
            )}
            {product.status === "ARCHIVED" && (
              <button onClick={() => void lifecycle("restore")} disabled={lifecycleBusy !== ""} className="inline-flex w-full items-center justify-center gap-2 rounded-[4px] border border-[#EAEAEC] px-4 py-2.5 text-xs font-bold text-[#535766] hover:border-brand-300 disabled:opacity-50">
                <RotateCcw size={14} aria-hidden /> Restore as draft
              </button>
            )}
            {canSubmit && <p className="text-[11px] text-[#5F636E]">Save changes first, then submit. Anything missing is marked in red in the form.</p>}
          </div>
        </section>

        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#282C3F]">Images</h2>
            <span className="text-[10px] font-bold text-[#5F636E]">{imageCount}/8</span>
          </div>
          <div className="mt-3 flex gap-2">
            {product.images.length ? product.images.slice(0, 4).map((image) => (
              <div key={image.id} className="h-14 w-14 overflow-hidden rounded-lg bg-[#F5F5F6]">
                {image.url ? (
                  <img src={image.url} alt={image.altText} className="h-full w-full object-cover" />
                ) : <ImageIcon size={18} className="m-auto mt-4 text-brand-300" aria-hidden />}
              </div>
            )) : <p className="text-[11px] text-[#535766]">No images yet. Images need Admin approval before they appear publicly.</p>}
          </div>
          <p className="mt-3 text-[10.5px] leading-4 text-[#5F636E]">Add or replace pictures in the uploader below. They are live at once.</p>
        </section>

        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#5F636E]">Product code</p>
          <p className="mt-1 font-mono text-sm font-bold text-[#282C3F]">{product.productCode}</p>
          <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-[#5F636E]">Variants</p>
          <p className="mt-1 text-[11px] text-[#535766]">
            {product.variants.length ? `${product.variants.length} colour × size combinations` : "None — single stock listing"}
          </p>
          {product.variants[0] && <p className="mt-2 break-all font-mono text-[10px] text-[#5F636E]">First SKU {product.variants[0].sku}</p>}
        </section>

        <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex items-center gap-2">
            <Clock3 size={14} className="text-[#5F636E]" aria-hidden />
            <h2 className="text-sm font-extrabold text-[#282C3F">Revision history</h2>
          </div>
          {logs.length ? (
            <ol className="mt-3 space-y-3">
              {logs.slice(0, 8).map((log) => (
                <li key={log.id} className="border-l-2 border-[#EAEAEC] pl-3">
                  <p className="text-[11px] font-bold text-[#282C3F]">{prettyStatus(log.action)}</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-[#535766]">{log.summary}</p>
                  <p className="mt-0.5 text-[10px] text-[#5F636E]">{formatDateTime(log.createdAt)} · {prettyStatus(log.actorRole)}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-[11px] text-[#535766]">No saved changes yet.</p>
          )}
        </section>

        <ProductVersions
          productId={product.id}
          basePath="/api/seller/products"
          refreshKey={versionKey}
          onRestored={(restored, restoredMessage) => {
            setProduct(restored as SellerProduct);
            toast(restoredMessage);
            setVersionKey((key) => key + 1);
            void loadHistory().catch(() => undefined);
            router.refresh();
          }}
        />

        <section className="rounded-[4px] bg-[#f4effb] p-5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#7a5fa0]">Public link</p>
          {product.status === "APPROVED" ? (
            <Link href={`/products/${encodeURIComponent(product.slug)}`} className="mt-1.5 block break-all text-[11px] font-bold text-brand-700 underline">/products/{product.slug}</Link>
          ) : (
            <p className="mt-1.5 break-all text-[11px] text-[#7a6a90]">/products/{product.slug}<br /><span className="text-[#5F636E]">Available after approval.</span></p>
          )}
        </section>
      </aside>
    </div>
  );
}
