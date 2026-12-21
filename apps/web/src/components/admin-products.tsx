"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import Link from "next/link";
import { AlertCircle, Check, ImageOff, LoaderCircle, Plus, RefreshCw, Search, X } from "lucide-react";
import { formatDateTime, formatTaka, prettyStatus } from "@/lib/format";
import { ProductReviewTabs } from "@/components/product-review-tabs";

type ProductStatus = "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "SUSPENDED" | "ARCHIVED";
type AdminProduct = {
  id: string;
  productCode: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  status: ProductStatus;
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  stockOnHand: number;
  brand: string | null;
  productType: string | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  updatedAt: string;
  seller: { id: string; storeName: string; storeSlug: string };
  category: { id: string; nameEn: string; slug: string };
  images: { id: string; url: string | null; altText: string; colorName: string | null; status: string; isPrimary: boolean }[];
  variants: { id: string; sku: string; colorName: string; colorHex: string; size: string; stockOnHand: number; pricePaisa: string | null }[];
  _count: { variants: number; reviews: number };
  reviewItems?: { id: string; section: string; field: string; issue: string; createdAt: string; resolvedAt: string | null }[];
};
type Payload = { products: AdminProduct[]; counts: Record<string, number>; pagination: { total: number } };

const tabs: Array<{ value: ProductStatus; label: string }> = [
  { value: "PENDING_APPROVAL", label: "Awaiting review" },
  { value: "APPROVED", label: "Live" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "REJECTED", label: "Rejected" },
  { value: "DRAFT", label: "Drafts" },
  { value: "ARCHIVED", label: "Archived" },
];

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

export function AdminProducts() {
  const [status, setStatus] = useState<ProductStatus>("PENDING_APPROVAL");
  const [search, setSearch] = useState("");
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
    const [notes, setNotes] = useState<Record<string, string>>({});
  const [openReject, setOpenReject] = useState("");
  const [pendingAction, setPendingAction] = useState<"REQUEST_CHANGES" | "REJECT">("REJECT");

  const load = useCallback(async (nextStatus: ProductStatus, term: string) => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ status: nextStatus });
      if (term.trim()) query.set("search", term.trim());
      setPayload((await api(`/api/admin/products?${query}`)) as Payload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load products.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(status, search);
    }, [status, load]);

  async function review(product: AdminProduct, action: "APPROVE" | "REQUEST_CHANGES" | "REJECT" | "SUSPEND" | "RESTORE", reviewItems?: { section: string; field: string; issue: string }[]) {
    const note = (notes[product.id] ?? "").trim();
    if (action === "REJECT" && !note) {
      setError("Add a short note so the seller knows what to fix.");
      setOpenReject(product.id);
      return;
    }
    setBusy(product.id);
    setError("");
    try {
      const data = await api(`/api/admin/products/${product.id}/review`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, notes: note || undefined, reviewItems }),
      });
      toast(data.message || "Product reviewed.");
      setOpenReject("");
      setNotes((current) => ({ ...current, [product.id]: "" }));
      await load(status, search);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Review failed.");
    } finally {
      setBusy("");
    }
  }

  const products = payload?.products ?? [];
  const counts = payload?.counts ?? {};

  return (
    <div>
      <div className="min-w-0">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
            <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-.02em] sm:text-[30px] tracking-[-1px] text-[#282C3F]">Product review</h1>
            <p className="mt-1 text-sm text-[#535766]">Review each listing once — price, stock, sizes, colours and pictures — then approve it for the public catalogue.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/products/new" className="inline-flex min-h-10 items-center gap-2 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-4 py-2.5 text-[11px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C]"><Plus size={14} aria-hidden /> New product</Link>
            <button onClick={() => void load(status, search)} className="inline-flex min-h-10 items-center gap-2 rounded-[4px] border border-[#D4D5D9] bg-white px-4 py-2.5 text-[11px] font-bold uppercase tracking-[.06em] text-[#282C3F] transition hover:border-[#282C3F]"><RefreshCw size={14} aria-hidden /> Refresh</button>
          </div>
        </header>

        <div className="mt-4">
          <ProductReviewTabs />
        </div>

        <section aria-label="Product totals" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {tabs.map((tab) => (
            <div key={tab.value} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#535766]">{tab.label}</p>
              <p className="mt-1.5 text-2xl font-extrabold text-[#282C3F]">{counts[tab.value] ?? 0}</p>
            </div>
          ))}
        </section>

        <div className="mt-7 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <nav aria-label="Filter products" className="flex gap-2 overflow-x-auto soft-scrollbar">
            {tabs.map((tab) => (
              <button key={tab.value} onClick={() => setStatus(tab.value)} aria-pressed={status === tab.value} className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${status === tab.value ? "bg-brand-600 text-white" : "border border-[#EAEAEC] bg-white text-[#535766] hover:border-brand-300"}`}>{tab.label}</button>
            ))}
          </nav>
          <form onSubmit={(event) => { event.preventDefault(); void load(status, search); }} className="flex h-11 items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 lg:w-72">
            <Search size={15} className="text-[#5F636E]" aria-hidden />
            <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search products or stores" placeholder="Product or store" className="w-full bg-transparent text-sm outline-none" />
          </form>
        </div>

        {error && <p role="alert" className="mt-5 flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-xs text-red-700"><AlertCircle size={14} aria-hidden />{error}</p>}
        

        {loading ? (
          <p className="py-20 text-center text-sm text-[#535766]">Loading products…</p>
        ) : !products.length ? (
          <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center text-sm text-[#535766]">Nothing in this view.</div>
        ) : (
          <div className="mt-5 space-y-4">
            {products.map((product) => {
              const pendingImage = product.images.find((image) => image.isPrimary) ?? product.images[0];
              return (
                <article key={product.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
                  <div className="flex flex-col gap-4 lg:flex-row">
                    <div className="flex h-32 w-full shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-[#F5F5F6] text-brand-300 lg:h-28 lg:w-28">
                      {pendingImage?.url ? (
                        <img src={pendingImage.url} alt={pendingImage.altText} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      ) : (
                        <div className="p-2 text-center"><ImageOff size={22} className="mx-auto" aria-hidden /><span className="mt-1 block text-[9px] leading-4 text-[#5F636E]">{pendingImage ? "Storage URL not configured" : "No image uploaded"}</span></div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="badge bg-[#F5F5F6] text-[#282C3F]">{prettyStatus(product.status)}</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-600">{product.category.nameEn}</span>
                        <span className="text-[10px] text-[#5F636E]">· Code {product.productCode}</span>
                        {product.images.length > 0 && <span className="text-[10px] text-[#5F636E]">· {new Set(product.images.map((image) => image.colorName).filter(Boolean)).size} colour(s) · {product.images.length} picture(s)</span>}
                      </div>
                      <h2 className="mt-1.5 text-base font-extrabold text-[#282C3F]">{product.nameEn}</h2>
                      {product.nameBn && <p className="text-xs text-[#535766]">{product.nameBn}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#535766]">
                        <span className="font-extrabold text-[#282C3F]">{formatTaka(product.pricePaisa)}</span>
                        {product.compareAtPricePaisa && <span className="line-through">{formatTaka(product.compareAtPricePaisa)}</span>}
                        <span>{product.stockOnHand} in stock</span>
                        {product._count?.variants ? <span>{product._count.variants} variants</span> : null}
                        {product._count?.reviews ? <span>{product._count.reviews} reviews</span> : null}
                        <span>Seller: <Link href={`/stores/${encodeURIComponent(product.seller.storeSlug)}`} className="font-bold text-brand-700 underline">{product.seller.storeName}</Link></span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#5F636E]">Submitted {formatDateTime(product.updatedAt)}{product.reviewNotes ? ` · Last note: ${product.reviewNotes}` : ""}</p>
                      {product.reviewItems && product.reviewItems.filter((item) => !item.resolvedAt).length > 0 && (
                        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Open review items</p>
                          <ul className="mt-1 space-y-1">
                            {product.reviewItems.filter((item) => !item.resolvedAt).map((item) => (
                              <li key={item.id} className="text-[11px] text-amber-800">{item.section} → {item.field}: {item.issue}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <details className="mt-3 rounded-lg border border-[#EFEFF2] bg-[#FCFCFD] p-3">
                        <summary className="cursor-pointer text-[11.5px] font-bold text-brand-700">View details — everything in this listing</summary>
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-[11.5px] text-[#535766] sm:grid-cols-4">
                          <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Category</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.category.nameEn}</dd></div>
                          <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Price</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{formatTaka(product.pricePaisa)}</dd></div>
                          <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Stock</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.stockOnHand} pieces</dd></div>
                          <div><dt className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Brand / type</dt><dd className="mt-0.5 font-semibold text-[#282C3F]">{product.brand || "—"}{product.productType ? ` · ${product.productType}` : ""}</dd></div>
                        </dl>
                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                          <div>
                            <p className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Colours, sizes and SKU</p>
                            <div className="mt-2 space-y-1.5">
                              {product.variants.length === 0 ? <p className="text-[11px] text-[#5F636E]">No variants.</p> : product.variants.map((variant) => (
                                <div key={variant.id} className="flex flex-wrap items-center gap-2 rounded-md bg-white px-2 py-1.5 text-[11px] text-[#535766]">
                                  <span className="h-3 w-3 rounded-full border border-[#E3E3E8]" style={{ backgroundColor: variant.colorHex }} aria-hidden />
                                  <span className="font-semibold text-[#282C3F]">{variant.colorName}</span>
                                  <span>{variant.size}</span>
                                  <span className="font-mono text-[10px] text-[#5F636E]">{variant.sku}</span>
                                  <span className="ml-auto">{variant.stockOnHand} pcs</span>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div>
                            <p className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">Pictures by colour</p>
                            <div className="mt-2 grid grid-cols-4 gap-1.5">
                              {product.images.length === 0 ? <p className="col-span-4 text-[11px] text-[#5F636E]">No picture yet.</p> : product.images.map((image) => (
                                <figure key={image.id} className="overflow-hidden rounded-md border border-[#EFEFF2] bg-white">
                                  {image.url ? <img src={image.url} alt={image.altText} loading="lazy" decoding="async" className="aspect-square w-full object-cover" /> : <div className="aspect-square bg-[#F5F5F6]" />}
                                  <figcaption className="truncate px-1 py-0.5 text-[9px] text-[#5F636E]">{image.colorName || "General"}{image.isPrimary ? " · default" : ""}</figcaption>
                                </figure>
                              ))}
                            </div>
                          </div>
                        </div>
                      </details>
                    </div>
                    <div className="flex shrink-0 flex-col gap-2 lg:w-40">
                      <Link href={`/admin/products/${encodeURIComponent(product.id)}/review`} className="inline-flex items-center justify-center rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-brand-700 hover:border-brand-300">Review workspace</Link>
                      <Link href={`/admin/products/${encodeURIComponent(product.id)}`} className="inline-flex items-center justify-center rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] hover:border-brand-300">Edit listing</Link>
                      {product.status === "PENDING_APPROVAL" ? (
                        <>
                          <button disabled={busy === product.id || product.images.length < 1} title={product.images.length ? undefined : "Add at least one picture first"} onClick={() => void review(product, "APPROVE")} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy === product.id ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />} Approve</button>
                          <button disabled={busy === product.id} onClick={() => { setPendingAction("REQUEST_CHANGES"); setOpenReject(openReject === product.id && pendingAction === "REQUEST_CHANGES" ? "" : product.id); }} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-200 px-3 py-2.5 text-xs font-bold text-amber-700 disabled:opacity-50">Request changes</button>
                          <button disabled={busy === product.id} onClick={() => { setPendingAction("REJECT"); setOpenReject(openReject === product.id && pendingAction === "REJECT" ? "" : product.id); }} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2.5 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={13} aria-hidden /> Reject</button>
                        </>
                      ) : null}
                      {product.status === "APPROVED" && (
                        <>
                          <Link href={`/products/${encodeURIComponent(product.slug)}`} className="inline-flex items-center justify-center rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] hover:border-brand-300">View public page</Link>
                          <button disabled={busy === product.id} onClick={() => void review(product, "SUSPEND")} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2.5 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={13} aria-hidden /> Suspend</button>
                        </>
                      )}
                      {product.status === "SUSPENDED" && (
                        <button disabled={busy === product.id} onClick={() => void review(product, "RESTORE")} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"><Check size={13} aria-hidden /> Lift suspension</button>
                      )}
                      {product.status === "DRAFT" && (
                        <button disabled={busy === product.id || product.images.length < 1} title={product.images.length ? undefined : "Add at least one picture first"} onClick={() => void review(product, "APPROVE")} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><Check size={13} aria-hidden /> Publish draft</button>
                      )}
                    </div>
                  </div>
                  {openReject === product.id && product.status === "PENDING_APPROVAL" && (
                    <div className="mt-4 border-t border-[#EAEAEC] pt-4">
                      <label className="field-label">{pendingAction === "REQUEST_CHANGES" ? "Changes needed (sent to the seller)" : "Reason for rejection (sent to the seller)"}
                        <textarea value={notes[product.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [product.id]: event.target.value }))} rows={2} maxLength={1000} placeholder="e.g. Price is inconsistent with the description. Please correct and resubmit." className="field-input resize-y" />
                      </label>
                      <div className="mt-3 flex gap-2">
                        <button disabled={busy === product.id} onClick={() => void review(product, pendingAction)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50">{pendingAction === "REQUEST_CHANGES" ? "Request changes" : "Confirm rejection"}</button>
                        <button onClick={() => setOpenReject("")} className="rounded-lg px-3 py-2 text-xs font-bold text-[#535766]">Cancel</button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <p className="mt-8 text-[11px] leading-5 text-[#535766]">Approving a product publishes it to the catalogue once it has at least one picture; suspending it removes the listing and pauses seller edits. Content changes by a seller return the listing to this queue automatically, and every action is written to the Admin audit log.</p>
      </div>
    </div>
  );
}
