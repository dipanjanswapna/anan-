"use client";

import { Check, Copy, PackageCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ProductGallery } from "@/components/product-gallery";
import { ProductPurchaseActions } from "@/components/product-purchase-actions";

export type ProductVariant = {
  id: string;
  colorName: string;
  colorHex: string;
  size: string;
  sku: string;
  barcode: string;
  stockOnHand: number;
  /** Optional price override for this exact colour/size. */
  pricePaisa?: string | null;
  /** Server-rendered QR code that deep-links to this colour and size. */
  qrSvg?: string;
};

export type ProductImage = { url: string | null; altText: string; isPrimary?: boolean; colorName?: string | null };

const sizeOrder = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "Free Size"];

function sortSizes(a: string, b: string) {
  const ai = sizeOrder.indexOf(a.toUpperCase());
  const bi = sizeOrder.indexOf(b.toUpperCase());
  if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * Colour → photo gallery → size → identity.
 *
 * The selected colour filters the gallery to that colourway's photos, the size
 * list only offers sizes that exist for that colour, and the identity block
 * shows the SKU plus a QR code that reopens this exact colour and size. Products
 * without variant data fall back to a plain gallery plus the seller details.
 */
export function ProductVariantShop({
  images,
  variants,
  initialColour,
  initialSize,
  productUrl,
  name,
  fallbackClass,
  header,
  productId,
  slug,
  pricePaisa,
  stockOnHand,
  preOrderLocked = false,
  children,
}: {
  images: ProductImage[];
  variants: ProductVariant[];
  initialColour?: string | null;
  initialSize?: string | null;
  productUrl?: string;
  name: string;
  fallbackClass: string;
  header: React.ReactNode;
  productId: string;
  slug: string;
  pricePaisa: string;
  stockOnHand: number;
  /** True while a pre-order campaign blocks the normal cart for this listing. */
  preOrderLocked?: boolean;
  children: React.ReactNode;
}) {
  const colours = useMemo(() => {
    const seen = new Map<string, { name: string; hex: string; stock: number }>();
    for (const variant of variants) {
      const entry = seen.get(variant.colorName);
      if (entry) entry.stock += variant.stockOnHand;
      else seen.set(variant.colorName, { name: variant.colorName, hex: variant.colorHex, stock: variant.stockOnHand });
    }
    return Array.from(seen.values());
  }, [variants]);

  const firstColour =
    colours.find((option) => option.name === initialColour) ??
    colours.find((option) => option.stock > 0) ??
    colours[0] ??
    null;
  const [colour, setColour] = useState<string | null>(firstColour?.name ?? null);
  const [chosenSize, setChosenSize] = useState<string | null>(initialSize ?? null);
  const [copied, setCopied] = useState<"sku" | null>(null);

  const sizes = useMemo(
    () => variants.filter((variant) => variant.colorName === colour).sort((a, b) => sortSizes(a.size, b.size)),
    [variants, colour],
  );

  // The first in-stock size is shown before the shopper chooses, so the SKU and
  // barcode are server-rendered with the rest of the page instead of appearing
  // only after hydration.
  const defaultSize = sizes.find((variant) => variant.stockOnHand > 0) ?? sizes[0] ?? null;
  const size = chosenSize && sizes.some((variant) => variant.size === chosenSize) ? chosenSize : (defaultSize?.size ?? null);
  const selected = variants.find((variant) => variant.colorName === colour && variant.size === size) ?? null;

  function chooseColour(name: string) {
    setColour(name);
    setChosenSize(null);
  }

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy(value: string, field: "sku") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(field);
    } catch {
      setCopied(null);
    }
  }

  const colourPhotos = colour ? images.filter((image) => image.colorName === colour) : [];
  const hasColourPhotos = colourPhotos.length > 0;
  const defaultImage = images.find((image) => image.isPrimary) ?? images[0];
  // A colour without its own photos falls back to the product's default picture.
  const galleryImages = hasColourPhotos ? colourPhotos : defaultImage ? [defaultImage] : [];
  const taggedColours = new Set(images.map((image) => image.colorName).filter(Boolean)).size;
  const totalStock = variants.reduce((sum, variant) => sum + variant.stockOnHand, 0);

  return (
    <div className="mt-3 grid gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,.92fr)] lg:gap-10">
      <div className="min-w-0">
        <ProductGallery
          images={galleryImages}
          name={name}
          fallbackClass={fallbackClass}
          showColourLabel={taggedColours > 1}
        />
        {colours.length > 1 ? (
          <p className="mt-2 text-center text-[11px] text-[#5F636E]" aria-live="polite">
            {hasColourPhotos
              ? `${colour} photos · ${galleryImages.length} of ${images.length}`
              : `No ${colour} photo yet — showing the default product picture`}
          </p>
        ) : null}
      </div>

      <div className="min-w-0">
        {header}

        {variants.length ? (
          <div className="mt-4 border-t border-[#EAEAEC] pt-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[10.5px] font-bold uppercase tracking-[.1em] text-[#282C3F]">
                Colour: <span className="text-[#535766]">{colour}</span>
              </p>
              <span className="text-[10.5px] text-[#5F636E]">
                {colours.length} {colours.length === 1 ? "colour" : "colours"} · {sizes.length}{" "}
                {sizes.length === 1 ? "size" : "sizes"}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2.5" role="group" aria-label="Choose a colour">
              {colours.map((option) => {
                const active = option.name === colour;
                return (
                  <button
                    key={option.name}
                    type="button"
                    onClick={() => chooseColour(option.name)}
                    aria-pressed={active}
                    aria-label={`${option.name}${option.stock < 1 ? " (out of stock)" : ""}`}
                    title={option.name}
                    className={`relative grid h-8 w-8 place-items-center rounded-full border transition ${
                      active ? "border-[#FF3F6C]" : "border-[#D4D5D9] hover:border-[#5F636E]"
                    }`}
                  >
                    <span
                      className="h-6 w-6 rounded-full border border-black/5"
                      style={{ backgroundColor: option.hex }}
                      aria-hidden
                    />
                    {option.stock < 1 ? (
                      <span className="pointer-events-none absolute inset-0 rounded-full bg-[linear-gradient(to_top_left,transparent_46%,#5F636E_46%,#5F636E_54%,transparent_54%)]" aria-hidden />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-[10.5px] font-bold uppercase tracking-[.1em] text-[#282C3F]">
              Size: <span className="text-[#535766]">{size ?? "—"}</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Choose a size">
              {sizes.map((variant) => {
                const active = variant.size === size;
                const soldOut = variant.stockOnHand < 1;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setChosenSize(variant.size)}
                    aria-pressed={active}
                    disabled={soldOut}
                    title={soldOut ? `${variant.size} is out of stock` : undefined}
                    className={`h-9 min-w-11 rounded-full border px-3 text-[12px] font-bold uppercase tracking-[.04em] transition ${
                      active
                        ? "border-[#FF3F6C] bg-[#FFF0F4] text-[#C21847]"
                        : soldOut
                          ? "cursor-not-allowed border-[#EAEAEC] text-[#C3C4CA] line-through"
                          : "border-[#D4D5D9] text-[#282C3F] hover:border-[#FF3F6C] hover:text-[#C21847]"
                    }`}
                  >
                    {variant.size}
                  </button>
                );
              })}
            </div>

            {selected ? (
              <section
                aria-labelledby="product-identity-heading"
                className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-white"
              >
                <div className="flex items-center justify-between gap-3 border-b border-[#EAEAEC] px-3.5 py-2.5">
                  <h2
                    id="product-identity-heading"
                    className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[.09em] text-[#282C3F]"
                  >
                    <PackageCheck size={13} className="text-[#C21847]" aria-hidden /> Product identity
                  </h2>
                  <span className="text-[10px] font-semibold uppercase tracking-[.06em] text-[#5F636E]">
                    Colour × size
                  </span>
                </div>

                <dl className="grid grid-cols-2 gap-x-3">
                  <div className="border-b border-[#EAEAEC] px-3.5 py-2.5">
                    <dt className="text-[9.5px] uppercase tracking-[.08em] text-[#5F636E]">Colour</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#282C3F]">
                      <span
                        className="h-3 w-3 rounded-full border border-black/10"
                        style={{ backgroundColor: selected.colorHex }}
                        aria-hidden
                      />
                      {selected.colorName}
                    </dd>
                  </div>
                  <div className="border-b border-[#EAEAEC] px-3.5 py-2.5">
                    <dt className="text-[9.5px] uppercase tracking-[.08em] text-[#5F636E]">Size</dt>
                    <dd className="mt-0.5 text-[12px] font-semibold text-[#282C3F]">{selected.size}</dd>
                  </div>

                  <div className="col-span-2 border-b border-[#EAEAEC] px-3.5 py-2.5">
                    <dt className="text-[9.5px] uppercase tracking-[.08em] text-[#5F636E]">SKU</dt>
                    <dd className="mt-0.5 flex items-center justify-between gap-2">
                      <code className="break-all font-mono text-[12px] font-semibold tracking-[.02em] text-[#282C3F]">
                        {selected.sku}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copy(selected.sku, "sku")}
                        aria-label="Copy SKU"
                        className="inline-flex shrink-0 items-center gap-1 rounded-[4px] px-1.5 py-1 text-[10px] font-bold uppercase tracking-[.05em] text-[#C21847] transition hover:bg-[#FFF0F4]"
                      >
                        {copied === "sku" ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
                        {copied === "sku" ? "Copied" : "Copy"}
                      </button>
                    </dd>
                  </div>

                  <div className="col-span-2 px-3.5 py-3">
                    <dt className="text-[9.5px] uppercase tracking-[.08em] text-[#5F636E]">Scan code</dt>
                    <dd className="mt-2 flex items-center gap-3.5">
                      <span className="shrink-0 rounded-[6px] border border-[#EAEAEC] bg-white p-2 shadow-[0_1px_2px_rgba(40,44,63,0.06)]">
                        {selected.qrSvg ? (
                          <span
                            role="img"
                            aria-label={`QR code that opens ${name}, colour ${selected.colorName}, size ${selected.size}`}
                            className="block h-[88px] w-[88px] [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
                            dangerouslySetInnerHTML={{ __html: selected.qrSvg }}
                          />
                        ) : (
                          <span className="grid h-[88px] w-[88px] place-items-center text-center text-[9.5px] leading-4 text-[#5F636E]">
                            QR code unavailable
                          </span>
                        )}
                        <span className="mt-1 block text-center text-[8px] font-bold uppercase tracking-[.16em] text-[#C21847]">
                          Scan me
                        </span>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[11.5px] font-semibold leading-4 text-[#282C3F]">
                          Point your camera here to open this exact variant
                        </span>
                        <span className="mt-1 block text-[10.5px] leading-4 text-[#5F636E]">
                          The code reopens this product with {selected.colorName} and size {selected.size} already selected.
                        </span>
                        {productUrl ? (
                          <span className="mt-1.5 block truncate font-mono text-[9.5px] text-[#5F636E]">
                            {productUrl.replace(/^https?:\/\//, "")}
                          </span>
                        ) : null}
                      </span>
                    </dd>
                  </div>
                </dl>

                <p
                  className={`border-t border-[#EAEAEC] px-3.5 py-2 text-[10.5px] font-semibold ${
                    selected.stockOnHand < 1 ? "text-[#FF5722]" : selected.stockOnHand <= 5 ? "text-[#B33E00]" : "text-[#03A685]"
                  }`}
                  aria-live="polite"
                >
                  {selected.stockOnHand < 1
                    ? "This colour and size is out of stock."
                    : selected.stockOnHand <= 5
                      ? `Only ${selected.stockOnHand} left in ${selected.colorName}, size ${selected.size}.`
                      : `${selected.stockOnHand} in stock for ${selected.colorName}, size ${selected.size}.`}
                </p>
              </section>
            ) : null}

            <p className="mt-2 text-[10px] leading-4 text-[#5F636E]">
              {variants.length} SKUs in this product · {totalStock} units across all colours and sizes. Every variant has its
              own QR code, so scanning the tag on the item you receive opens the same colour and size.
            </p>
          </div>
        ) : null}

        <ProductPurchaseActions
          productId={productId}
          slug={slug}
          stockOnHand={selected ? selected.stockOnHand : stockOnHand}
          pricePaisa={selected?.pricePaisa ?? pricePaisa}
          variantId={selected?.id ?? null}
          variantLabel={selected ? `${selected.colorName} / ${selected.size}` : null}
          preOrderLocked={preOrderLocked}
        />

        {children}
      </div>
    </div>
  );
}
