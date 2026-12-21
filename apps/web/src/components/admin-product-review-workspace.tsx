"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import Link from "next/link";
import { ArrowLeft, Check, LoaderCircle, ShieldAlert, X } from "lucide-react";
import { formatDateTime, formatTaka } from "@/lib/format";

type SectionKey =
  | "overview" | "basic" | "category" | "variants" | "media" | "pricing" | "inventory" | "shipping" | "seo" | "seller" | "history" | "quality" | "suspension" | "tools";

const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "basic", label: "Basic information" },
  { key: "category", label: "Category & attributes" },
  { key: "variants", label: "Variants & colours" },
  { key: "media", label: "Media gallery" },
  { key: "pricing", label: "Pricing" },
  { key: "inventory", label: "Inventory" },
  { key: "shipping", label: "Shipping & policies" },
  { key: "seo", label: "SEO" },
  { key: "seller", label: "Seller information" },
  { key: "quality", label: "Quality & risk" },
  { key: "suspension", label: "Suspension" },
  { key: "tools", label: "AI tools" },
  { key: "history", label: "Change history" },
];

type Product = any;

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

export function AdminProductReviewWorkspace({ productId }: { productId: string }) {
  const [product, setProduct] = useState<Product | null>(null);
  const [quality, setQuality] = useState<any | null>(null);
  const [versions, setVersions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [section, setSection] = useState<SectionKey>("overview");
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState("");
  const [openReject, setOpenReject] = useState(false);
  const [pendingAction, setPendingAction] = useState<"REQUEST_CHANGES" | "REJECT" | "ARCHIVE">("REJECT");
  const [reviewItems, setReviewItems] = useState<any[]>([]);
  const [suspensions, setSuspensions] = useState<any[]>([]);
  const [editingSid, setEditingSid] = useState<string | null>(null);
  const [suspForm, setSuspForm] = useState({ reason: "", sellerResponse: "", correctiveAction: "", evidence: "", internalNotes: "" });
  const [assignReviewerId, setAssignReviewerId] = useState("");
  const [priority, setPriority] = useState("NORMAL");
  const [toolResults, setToolResults] = useState<any>(null);
  const [toolsBusy, setToolsBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [p, q, r, v, s] = await Promise.all([
        api(`/api/admin/products/${productId}`),
        api(`/api/admin/products/${productId}/quality`).catch(() => null),
        api(`/api/admin/products/${productId}/review-items`).catch(() => []),
        api(`/api/admin/products/${productId}/versions`).catch(() => ({ versions: [] })),
        api(`/api/admin/products/${productId}/suspensions`).catch(() => []),
      ]);
      setProduct(p?.product ?? p);
      setQuality(q);
      setReviewItems(Array.isArray(r) ? r : r?.items ?? []);
      setVersions(v?.versions ?? v ?? []);
      setSuspensions(Array.isArray(s) ? s : s?.items ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load product.");
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => { void load(); }, [load]);

  async function review(action: "APPROVE" | "REQUEST_CHANGES" | "REJECT" | "SUSPEND" | "RESTORE" | "ARCHIVE") {
    if ((action === "REJECT" || action === "REQUEST_CHANGES" || action === "ARCHIVE") && !notes.trim()) {
      setError(action === "ARCHIVE" ? "An archive reason is required." : action === "REJECT" ? "A rejection reason is required." : "Describe the changes the seller must make.");
      return;
    }
    setBusy(action);
    setError("");
    try {
      const data = await api(`/api/admin/products/${productId}/review`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, notes: notes.trim() || undefined }),
      });
      toast(data.message || "Product reviewed.");
      setNotes("");
      setOpenReject(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Review failed.");
    } finally {
      setBusy("");
    }
  }

  async function runTools() {
    setToolsBusy(true);
    setError("");
    try {
      const [q, dup, pr, se, inv, sl, rec] = await Promise.all([
        api(`/api/admin/tools/quality`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
        api(`/api/admin/tools/duplicate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
        api(`/api/admin/tools/price`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
        api(`/api/admin/tools/seo`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
        api(`/api/admin/tools/inventory`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
        api(`/api/admin/tools/seller-listing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
        api(`/api/admin/tools/recommendations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: productId }) }),
      ]);
      setToolResults({ quality: q, duplicate: dup, price: pr, seo: se, inventory: inv, sellerListing: sl, recommendations: rec });
      toast("AI tools finished.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tools failed.");
    } finally {
      setToolsBusy(false);
    }
  }

  async function saveSuspension() {
    if (!editingSid) return;
    setBusy("suspension");
    setError("");
    try {
      await api(`/api/admin/products/${productId}/suspensions`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: editingSid, ...suspForm }),
      });
      toast("Suspension updated.");
      setEditingSid(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Update failed.");
    } finally {
      setBusy("");
    }
  }

  async function assign() {
    if (!assignReviewerId.trim()) { setError("Enter a reviewer user id."); return; }
    setBusy("assign");
    setError("");
    try {
      await api(`/api/admin/products/${productId}/assign-reviewer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reviewerUserId: assignReviewerId.trim(), priority, dueInDays: 3 }),
      });
      toast("Reviewer assigned.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Assignment failed.");
    } finally {
      setBusy("");
    }
  }

  if (loading) return <p className="py-20 text-center text-sm text-[#535766]">Loading review workspace…</p>;
  if (error && !product) return <p role="alert" className="rounded-[4px] bg-red-50 p-3 text-xs text-red-700">{error}</p>;
  if (!product) return <p className="py-20 text-center text-sm text-[#535766]">Product not found.</p>;

  const openItems = (reviewItems ?? []).filter((i: any) => !i.resolvedAt);

  return (
    <div className="space-y-4">
      <div>
        <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#C21847]">
          <ArrowLeft size={13} aria-hidden /> Product review
        </Link>
        <header className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Review workspace</p>
            <h1 className="mt-1.5 text-[22px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[26px]">{product.nameEn}</h1>
            <p className="mt-1 text-[11.5px] text-[#535766]">Code {product.productCode} · Seller {product.seller?.storeName ?? "—"} · Status {product.status}</p>
          </div>
          <div className="flex items-center gap-2">
            {quality && <span className="rounded-full bg-[#F5F5F6] px-3 py-1 text-[11px] font-bold text-[#282C3F]">Quality {quality.score}/100</span>}
            <span className="rounded-full bg-[#F5F5F6] px-3 py-1 text-[11px] font-bold text-[#282C3F]">{openItems.length} open item(s)</span>
          </div>
        </header>
      </div>

      {error && <p role="alert" className="flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-xs text-red-700"><ShieldAlert size={14} aria-hidden />{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[200px_1fr_320px]">
        {/* Left: section nav */}
        <nav aria-label="Review sections" className="rounded-[4px] border border-[#EAEAEC] bg-white p-2">
          <ul className="grid gap-0.5">
            {SECTIONS.map((s) => (
              <li key={s.key}>
                <button onClick={() => setSection(s.key)} aria-pressed={section === s.key}
                  className={`flex w-full min-h-[30px] items-center rounded-[4px] px-2.5 py-1 text-left text-[12px] font-semibold transition ${section === s.key ? "bg-brand-600 text-white" : "text-[#535766] hover:bg-[#F5F5F6]"}`}>
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Center: section content */}
        <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          {section === "overview" && (
            <div className="space-y-3 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Overview</h2>
              <dl className="grid grid-cols-2 gap-3">
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Name (EN)</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.nameEn}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Name (BN)</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.nameBn || "—"}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Brand</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.brand || "—"}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Type</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.productType}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Category</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.category?.nameEn}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Price</dt><dd className="mt-0.5 font-extrabold text-[#282C3F]">{formatTaka(product.pricePaisa)}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Stock</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.stockOnHand}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Variants</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product._count?.variants ?? product.variants?.length ?? 0}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Images</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product._count?.images ?? product.images?.length ?? 0}</dd></div>
                <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Updated</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{formatDateTime(product.updatedAt)}</dd></div>
              </dl>
              {product.reviewNotes && <p className="mt-3 rounded-md bg-amber-50 p-2 text-[11.5px] text-amber-800">Last note: {product.reviewNotes}</p>}
            </div>
          )}

          {section === "basic" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Basic information</h2>
              <p><span className="font-bold text-[#282C3F]">Short (EN):</span> {product.shortDescriptionEn || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Short (BN):</span> {product.shortDescriptionBn || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Description (EN):</span> {product.descriptionEn || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Description (BN):</span> {product.descriptionBn || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Tags:</span> {(product.tags || []).join(", ") || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Search keywords:</span> {product.searchKeywords || "—"}</p>
            </div>
          )}

          {section === "category" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Category & attributes</h2>
              <p><span className="font-bold text-[#282C3F]">Category:</span> {product.category?.nameEn} ({product.category?.slug})</p>
              <p><span className="font-bold text-[#282C3F]">Attributes:</span></p>
              <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-[#F5F5F6] p-2 text-[11px]">{JSON.stringify(product.attributes, null, 2)}</pre>
              <p><span className="font-bold text-[#282C3F]">Category attributes:</span></p>
              <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-[#F5F5F6] p-2 text-[11px]">{JSON.stringify(product.attributeValues, null, 2)}</pre>
            </div>
          )}

          {section === "variants" && (
            <div className="space-y-2">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Variants</h2>
              {(product.variants || []).length === 0 ? <p className="text-[12.5px] text-[#535766]">No variants.</p> : (
                <div className="space-y-1.5">
                  {product.variants.map((v: any) => (
                    <div key={v.id} className="flex flex-wrap items-center gap-2 rounded-md bg-[#F5F5F6] px-2 py-1.5 text-[11.5px] text-[#535766]">
                      <span className="h-3 w-3 rounded-full border border-[#E3E3E8]" style={{ backgroundColor: v.colorHex }} aria-hidden />
                      <span className="font-semibold text-[#282C3F]">{v.colorName}</span>
                      <span>{v.size}</span>
                      <span className="font-mono text-[10px] text-[#5F636E]">{v.sku}</span>
                      {v.barcode && <span className="font-mono text-[10px] text-[#5F636E]">BC {v.barcode}</span>}
                      <span className="ml-auto">{v.stockOnHand} pcs</span>
                      {v.pricePaisa && <span className="font-bold text-[#282C3F]">{formatTaka(v.pricePaisa)}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === "media" && (
            <div className="space-y-2">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Media gallery</h2>
              {(product.images || []).length === 0 ? <p className="text-[12.5px] text-[#535766]">No images.</p> : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {product.images.map((img: any) => (
                    <figure key={img.id} className="overflow-hidden rounded-md border border-[#EFEFF2] bg-white">
                      {img.url ? <img src={img.url} alt={img.altText} loading="lazy" className="aspect-square w-full object-cover" /> : <div className="aspect-square bg-[#F5F5F6]" />}
                      <figcaption className="truncate px-1 py-0.5 text-[9px] text-[#5F636E]">{img.colorName || "General"}{img.isPrimary ? " · default" : ""}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
              {product.videoUrl && <p className="mt-3 text-[12px] text-[#535766]">Video: <a className="text-brand-700 underline" href={product.videoUrl} target="_blank" rel="noreferrer">{product.videoUrl}</a></p>}
            </div>
          )}

          {section === "pricing" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Pricing</h2>
              <p><span className="font-bold text-[#282C3F]">Selling:</span> {formatTaka(product.pricePaisa)}</p>
              <p><span className="font-bold text-[#282C3F]">Compare-at:</span> {product.compareAtPricePaisa ? formatTaka(product.compareAtPricePaisa) : "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Cost (admin-only):</span> {product.costPricePaisa ? formatTaka(product.costPricePaisa) : "—"}</p>
            </div>
          )}

          {section === "inventory" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Inventory</h2>
              <p><span className="font-bold text-[#282C3F]">Stock on hand:</span> {product.stockOnHand}</p>
              <p><span className="font-bold text-[#282C3F]">Low stock alert:</span> {product.lowStockAlert}</p>
              <p><span className="font-bold text-[#282C3F]">Track inventory:</span> {String(product.trackInventory)}</p>
              <p><span className="font-bold text-[#282C3F]">Warehouse:</span> {product.warehouse || "—"}</p>
            </div>
          )}

          {section === "shipping" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Shipping & policies</h2>
              <p><span className="font-bold text-[#282C3F]">Weight (g):</span> {product.weightGrams ?? "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Dimensions (mm):</span> {product.lengthMm ?? "—"} × {product.widthMm ?? "—"} × {product.heightMm ?? "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Shipping class:</span> {product.shippingClass || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Manufacturer:</span> {product.manufacturer || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Country of origin:</span> {product.countryOfOrigin || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Warranty (days):</span> {product.warrantyDays ?? "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Return days:</span> {product.returnDays ?? "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Return eligible:</span> {String(product.returnEligible)}</p>
            </div>
          )}

          {section === "seo" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">SEO</h2>
              <p><span className="font-bold text-[#282C3F]">SEO title:</span> {product.seoTitle || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Meta description:</span> {product.seoDescription || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">URL slug:</span> {product.slug}</p>
            </div>
          )}

          {section === "seller" && (
            <div className="space-y-2 text-[12.5px] text-[#535766]">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Seller information</h2>
              <p><span className="font-bold text-[#282C3F]">Store:</span> {product.seller?.storeName} ({product.seller?.storeSlug})</p>
              <p><span className="font-bold text-[#282C3F]">Seller id:</span> {product.seller?.id}</p>
              <p><span className="font-bold text-[#282C3F]">Created by:</span> {product.createdByUserId || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Assigned reviewer:</span> {product.assignedReviewerId || "—"}</p>
              <p><span className="font-bold text-[#282C3F]">Priority:</span> {product.reviewPriority || "NORMAL"}</p>
              <p><span className="font-bold text-[#282C3F]">Due:</span> {product.reviewDueAt ? formatDateTime(product.reviewDueAt) : "—"}</p>
            </div>
          )}

          {section === "quality" && (
            <div className="space-y-3">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Quality & risk</h2>
              {quality ? (
                <>
                  <p className="text-[24px] font-extrabold text-[#282C3F]">{quality.score}/100</p>
                  <div className="space-y-2">
                    {(quality.sections || []).map((s: any) => (
                      <div key={s.key} className="flex items-center justify-between rounded-md bg-[#F5F5F6] px-3 py-2 text-[12px]">
                        <span className="font-semibold text-[#282C3F]">{s.label}</span>
                        <span className="text-[#535766]">{s.score}/{s.max}</span>
                      </div>
                    ))}
                  </div>
                  {(quality.issues || []).length > 0 && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Issues</p>
                      <ul className="mt-1 space-y-1">
                        {quality.issues.map((i: string, idx: number) => <li key={idx} className="text-[11.5px] text-amber-800">• {i}</li>)}
                      </ul>
                    </div>
                  )}
                  {(quality.risks || []).length > 0 && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Risk flags</p>
                      <ul className="mt-1 space-y-1">
                        {quality.risks.map((r: any, idx: number) => <li key={idx} className="text-[11.5px] text-rose-800">[{r.level}] {r.message}</li>)}
                      </ul>
                    </div>
                  )}
                </>
              ) : <p className="text-[12.5px] text-[#535766]">Quality data unavailable.</p>}
            </div>
          )}

          {section === "suspension" && (
            <div className="space-y-3">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Suspension management</h2>
              {suspensions.length === 0 ? <p className="text-[12.5px] text-[#535766]">No suspension records.</p> : (
                <div className="space-y-3">
                  {suspensions.map((s: any) => (
                    <div key={s.id} className="rounded-md border border-[#EAEAEC] bg-[#F5F5F6] p-3 text-[12px] text-[#535766]">
                      <p><span className="font-bold text-[#282C3F]">Reason:</span> {s.reason}</p>
                      <p><span className="font-bold text-[#282C3F]">Previous status:</span> {s.previousStatus}</p>
                      <p><span className="font-bold text-[#282C3F]">Suspended:</span> {s.suspendedAt ? formatDateTime(s.suspendedAt) : "—"}</p>
                      <p><span className="font-bold text-[#282C3F]">Seller response:</span> {s.sellerResponse || "—"}</p>
                      <p><span className="font-bold text-[#282C3F]">Corrective action:</span> {s.correctiveAction || "—"}</p>
                      <p><span className="font-bold text-[#282C3F]">Evidence:</span> {s.evidence || "—"}</p>
                      <p><span className="font-bold text-[#282C3F]">Internal notes:</span> {s.internalNotes || "—"}</p>
                      {s.reinstatedAt ? <p><span className="font-bold text-[#282C3F]">Reinstated:</span> {formatDateTime(s.reinstatedAt)}</p> : null}
                      {!s.reinstatedAt && (
                        <button
                          onClick={() => {
                            setEditingSid(s.id);
                            setSuspForm({
                              reason: s.reason || "",
                              sellerResponse: s.sellerResponse || "",
                              correctiveAction: s.correctiveAction || "",
                              evidence: s.evidence || "",
                              internalNotes: s.internalNotes || "",
                            });
                          }}
                          className="mt-2 inline-flex items-center gap-1 rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-[11px] font-bold text-[#282C3F]"
                        >
                          Edit suspension
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {editingSid && (
                <div className="rounded-md border border-[#EAEAEC] bg-white p-4 space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#C21847]">Edit suspension</p>
                  <label className="field-label">Reason
                    <input value={suspForm.reason} onChange={(e) => setSuspForm({ ...suspForm, reason: e.target.value })} className="field-input" />
                  </label>
                  <label className="field-label">Seller response
                    <textarea value={suspForm.sellerResponse} onChange={(e) => setSuspForm({ ...suspForm, sellerResponse: e.target.value })} rows={2} className="field-input resize-y" />
                  </label>
                  <label className="field-label">Corrective action
                    <textarea value={suspForm.correctiveAction} onChange={(e) => setSuspForm({ ...suspForm, correctiveAction: e.target.value })} rows={2} className="field-input resize-y" />
                  </label>
                  <label className="field-label">Evidence
                    <input value={suspForm.evidence} onChange={(e) => setSuspForm({ ...suspForm, evidence: e.target.value })} className="field-input" />
                  </label>
                  <label className="field-label">Internal notes
                    <textarea value={suspForm.internalNotes} onChange={(e) => setSuspForm({ ...suspForm, internalNotes: e.target.value })} rows={2} className="field-input resize-y" />
                  </label>
                  <div className="flex gap-2">
                    <button disabled={busy !== ""} onClick={() => void saveSuspension()} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                      {busy === "suspension" ? <LoaderCircle size={13} className="animate-spin" /> : null} Save
                    </button>
                    <button onClick={() => setEditingSid(null)} className="rounded-lg px-3 py-2 text-xs font-bold text-[#535766]">Cancel</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {section === "tools" && (
            <div className="space-y-3">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">AI tools (advisory)</h2>
              <p className="text-[11.5px] text-[#535766]">Results are advisory only. They never approve or reject a product.</p>
              <div className="flex flex-wrap items-center gap-2">
                <button disabled={toolsBusy} onClick={() => void runTools()} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {toolsBusy ? <LoaderCircle size={13} className="animate-spin" /> : null} Run tools
                </button>
                <Link href={`/admin/tools?productId=${productId}`} className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] hover:bg-[#F5F5F6]">Open full tools console</Link>
              </div>
              {toolResults && (
                <div className="space-y-3">
                  {toolResults.quality?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">Quality: {toolResults.quality.result.quality?.score}/100</p>
                      {(toolResults.quality.result.risks || []).length > 0 && (
                        <ul className="mt-1 space-y-1">{toolResults.quality.result.risks.map((r: any, i: number) => <li key={i} className="text-[11px] text-rose-700">[{r.level}] {r.message}</li>)}</ul>
                      )}
                    </div>
                  )}
                  {toolResults.duplicate?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">Duplicate matches: {(toolResults.duplicate.result.matches || []).length}</p>
                      {(toolResults.duplicate.result.matches || []).slice(0, 5).map((m: any, i: number) => (
                        <p key={i} className="text-[11px] text-amber-800">Product {String(m.candidateId).slice(0, 8)} · name {Math.round((m.nameSimilarity || 0) * 100)}% · image {m.imageOverlap ? "match" : "—"} · SKU {m.skuOverlap ? "match" : "—"}</p>
                      ))}
                    </div>
                  )}
                  {toolResults.price?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">Price findings</p>
                      {(toolResults.price.result.findings || []).length === 0 ? <p className="text-[11px] text-[#535766]">No issues.</p> : (
                        <ul className="mt-1 space-y-1">{toolResults.price.result.findings.map((f: any, i: number) => <li key={i} className="text-[11px] text-amber-800">[{f.level}] {f.message}</li>)}</ul>
                      )}
                    </div>
                  )}
                  {toolResults.seo?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">SEO findings</p>
                      {(toolResults.seo.result.findings || []).length === 0 ? <p className="text-[11px] text-[#535766]">No issues.</p> : (
                        <ul className="mt-1 space-y-1">{toolResults.seo.result.findings.map((f: any, i: number) => <li key={i} className="text-[11px] text-amber-800">{f.field}: {f.issue}</li>)}</ul>
                      )}
                    </div>
                  )}
                  {toolResults.inventory?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">Inventory findings</p>
                      {(toolResults.inventory.result.inventory?.findings || []).length === 0 ? <p className="text-[11px] text-[#535766]">No issues.</p> : (
                        <ul className="mt-1 space-y-1">{toolResults.inventory.result.inventory.findings.map((f: any, i: number) => <li key={i} className="text-[11px] text-amber-800">[{f.level}] {f.message}</li>)}</ul>
                      )}
                    </div>
                  )}
                  {toolResults.sellerListing?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">Seller listing: {toolResults.sellerListing.result.sellerListing?.listingQuality} (score {toolResults.sellerListing.result.sellerListing?.qualityScore}/100)</p>
                      {(toolResults.sellerListing.result.sellerListing?.policyComplianceIssues || []).length > 0 && (
                        <ul className="mt-1 space-y-1">{toolResults.sellerListing.result.sellerListing.policyComplianceIssues.map((m: string, i: number) => <li key={i} className="text-[11px] text-amber-800">{m}</li>)}</ul>
                      )}
                    </div>
                  )}
                  {toolResults.recommendations?.result && (
                    <div className="rounded-md bg-[#F5F5F6] p-3">
                      <p className="text-[11px] font-bold text-[#282C3F]">Recommendations: {toolResults.recommendations.result.recommendations?.similarProducts?.length ?? 0} similar, {toolResults.recommendations.result.recommendations?.suggestedTags?.length ?? 0} tag suggestions</p>
                      {(toolResults.recommendations.result.recommendations?.suggestedTags || []).length > 0 && (
                        <p className="mt-1 text-[11px] text-[#535766]">Tags: {toolResults.recommendations.result.recommendations.suggestedTags.join(", ")}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {section === "history" && (
            <div className="space-y-2">
              <h2 className="text-[15px] font-extrabold text-[#282C3F]">Change history</h2>
              {(versions || []).length === 0 ? <p className="text-[12.5px] text-[#535766]">No versions recorded.</p> : (
                <div className="space-y-1.5">
                  {versions.map((v: any) => (
                    <div key={v.id ?? v.version} className="rounded-md bg-[#F5F5F6] px-3 py-2 text-[11.5px] text-[#535766]">
                      <span className="font-bold text-[#282C3F]">v{v.version}</span> · {v.action} · {v.actorRole} · {v.createdAt ? formatDateTime(v.createdAt) : ""}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: reviewer actions */}
        <aside className="space-y-3">
          <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C21847]">Reviewer actions</p>
            {product.status === "PENDING_APPROVAL" || product.status === "DRAFT" ? (
              <div className="mt-3 grid gap-2">
                <button disabled={busy !== ""} onClick={() => void review("APPROVE")} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                  {busy === "APPROVE" ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Approve
                </button>
                <button disabled={busy !== ""} onClick={() => { setPendingAction("REQUEST_CHANGES"); setOpenReject(true); }} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-200 px-3 py-2.5 text-xs font-bold text-amber-700 disabled:opacity-50">Request changes</button>
                <button disabled={busy !== ""} onClick={() => { setPendingAction("REJECT"); setOpenReject(true); }} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2.5 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={13} /> Reject</button>
              </div>
            ) : product.status === "APPROVED" ? (
              <div className="mt-3 grid gap-2">
                <Link href={`/products/${product.slug}`} className="inline-flex items-center justify-center rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766]">View public page</Link>
                <button disabled={busy !== ""} onClick={() => void review("SUSPEND")} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2.5 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={13} /> Suspend</button>
              </div>
            ) : product.status === "SUSPENDED" ? (
              <div className="mt-3 grid gap-2">
                <button disabled={busy !== ""} onClick={() => void review("RESTORE")} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"><Check size={13} /> Lift suspension</button>
                <button disabled={busy !== ""} onClick={() => { setPendingAction("ARCHIVE"); setOpenReject(true); }} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2.5 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={13} /> Archive</button>
              </div>
            ) : null}
          </div>

          {openReject && (
            <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
              <label className="field-label">{pendingAction === "REQUEST_CHANGES" ? "Changes needed" : pendingAction === "ARCHIVE" ? "Archive reason" : "Rejection reason"}
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={1000} className="field-input resize-y" />
              </label>
              <div className="mt-3 flex gap-2">
                <button disabled={busy !== ""} onClick={() => void review(pendingAction)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{pendingAction === "REQUEST_CHANGES" ? "Request changes" : pendingAction === "ARCHIVE" ? "Confirm archive" : "Confirm rejection"}</button>
                <button onClick={() => setOpenReject(false)} className="rounded-lg px-3 py-2 text-xs font-bold text-[#535766]">Cancel</button>
              </div>
            </div>
          )}

          {openItems.length > 0 && (
            <div className="rounded-[4px] border border-amber-200 bg-amber-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Open review items</p>
              <ul className="mt-2 space-y-1.5">
                {openItems.map((item: any) => (
                  <li key={item.id} className="text-[11.5px] text-amber-800">
                    <span className="font-bold">{item.section}</span> → {item.field}: {item.issue}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C21847]">Assign reviewer</p>
            <div className="mt-3 grid gap-2">
              <input value={assignReviewerId} onChange={(e) => setAssignReviewerId(e.target.value)} placeholder="Reviewer user id" className="field-input" />
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className="field-input">
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
              <button disabled={busy !== ""} onClick={() => void assign()} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#282C3F] disabled:opacity-50">
                {busy === "assign" ? <LoaderCircle size={13} className="animate-spin" /> : null} Assign
              </button>
            </div>
          </div>

          <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C21847]">Quality</p>
            {quality ? (
              <div className="mt-2">
                <p className="text-[22px] font-extrabold text-[#282C3F]">{quality.score}/100</p>
                <p className="text-[11px] text-[#535766]">{(quality.risks || []).length} risk flag(s)</p>
              </div>
            ) : <p className="mt-2 text-[11.5px] text-[#535766]">Unavailable</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}