import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { formatTaka } from "@/lib/format";
import { capabilityCopy, digitalDeliveryLabel, digitalSlaText, DIGITAL_PAYMENT_NOTICE } from "@/lib/capability-copy";
import { getPlatformOverview } from "@/lib/platform";

export const metadata: Metadata = {
  title: "ANAN Digital — gift cards, top-ups, downloads",
  description: "Digital codes, game top-ups and downloads on ANAN. Payment is verified manually by staff before delivery to your order page.", alternates: { canonical: "/digital" } };

type DigitalPlan = { id: string; name: string; pricePaisa: number; stockLabel: string | null };
type DigitalProduct = {
  id: string;
  slug: string;
  nameEn: string;
  shortDescription: string | null;
  imageUrl: string | null;
  deliveryMode: "CODE_POOL" | "MANUAL" | "PROVIDER_API" | "INSTANT_DOWNLOAD";
  pricePaisa: number;
  compareAtPricePaisa: number | null;
  slaMinutes: number;
  featured: boolean;
  region: string | null;
  type: { code: string; nameEn: string };
  plans: DigitalPlan[];
};
type DigitalType = { id: string; code: string; nameEn: string; description: string | null; count: number };

const API = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

const typeIcon: Record<string, string> = {
  GIFT_CARD: "🎁",
  GAME_TOPUP: "🎮",
  AI_SUBSCRIPTION: "🤖",
  DIGITAL_DOWNLOAD: "📥",
  SOFTWARE_LICENSE: "🔑",
  CLOUD_SERVICE: "☁️",
};

async function load(query: string) {
  const [products, types] = await Promise.all([
    fetch(`${API}/digital/products?limit=48&${query}`, { cache: "no-store", signal: AbortSignal.timeout(8000) }).then((response) => (response.ok ? response.json() : { items: [], total: 0 })).catch(() => ({ items: [], total: 0 })),
    fetch(`${API}/digital/types`, { cache: "no-store", signal: AbortSignal.timeout(8000) }).then((response) => (response.ok ? response.json() : { types: [] })).catch(() => ({ types: [] })),
  ]);
  return { products: (products.items ?? []) as DigitalProduct[], total: Number(products.total ?? 0), types: (types.types ?? []) as DigitalType[] };
}

export default async function DigitalStorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const rawType = Array.isArray(query.type) ? query.type[0] : query.type;
  const type = rawType && /^[A-Z_]{3,40}$/.test(rawType) ? rawType : "";
  const [{ products, total, types }, platform] = await Promise.all([
    load(type ? `type=${type}` : ""),
    getPlatformOverview(),
  ]);
  const fulfilmentText = capabilityCopy(
    platform,
    "digital.fulfilment",
    "Delivery is recorded on your order page after staff verify payment.",
  );
  const supplierText = capabilityCopy(
    platform,
    "digital.supplier_api",
    "Supplier top-ups are confirmed by an ANAN operator; no automatic supplier delivery is promised.",
  );
  const activeType = types.find((row) => row.code === type);

  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <section className="border-b border-[#EAEAEC] bg-gradient-to-r from-[#FFF0F4] via-white to-[#F7F1FF]">
        <div className="mx-auto grid max-w-[1180px] gap-6 px-4 py-10 sm:px-6 md:grid-cols-[1.15fr_.85fr] md:items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#FF3F6C]/25 bg-white px-3 py-1 text-[10.5px] font-extrabold uppercase tracking-[.14em] text-[#C21847]">
              ANAN Digital
            </span>
            <h1 className="mt-3 text-[32px] font-extrabold leading-[1.05] tracking-[-.03em] text-[#282C3F] sm:text-[42px]">
              Codes, top-ups and downloads, delivered after payment verification.
            </h1>
            <p className="mt-3 max-w-[620px] text-sm leading-6 text-[#535766]">
              Gift cards, game credits and digital downloads priced in BDT. {fulfilmentText} {DIGITAL_PAYMENT_NOTICE}
            </p>
            <div className="mt-5 flex flex-wrap gap-2 text-[11.5px] font-bold text-[#535766]">
              {["Order-page delivery", "BDT pricing", "Manual payment verification", "Refund review"].map((item) => (
                <span key={item} className="rounded-full border border-[#EAEAEC] bg-white px-3 py-1.5">✓ {item}</span>
              ))}
            </div>
          </div>
          <div className="rounded-[6px] border border-[#EAEAEC] bg-white p-5 shadow-[0_14px_40px_rgba(40,44,63,.06)]">
            <p className="text-[10.5px] font-extrabold uppercase tracking-[.12em] text-[#5F636E]">How delivery works</p>
            <ol className="mt-3 space-y-3 text-sm text-[#535766]">
              {[
                "Choose a plan and fill the fields the product needs, such as Player ID or region.",
                "ANAN staff verify the payment reference manually — no card details are collected by this store.",
                "A code, download link or operator delivery is then recorded in your order page.",
              ].map((step, index) => (
                <li key={step} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FFF0F4] text-[11px] font-extrabold text-[#C21847]">{index + 1}</span>
                  <span className="leading-6">{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1180px] px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/digital" className={`rounded-full border px-4 py-2 text-xs font-extrabold ${!type ? "border-[#FF3F6C] bg-[#D61C4E] hover:bg-[#C21847] text-white" : "border-[#EAEAEC] bg-white text-[#535766] hover:border-[#FF3F6C]"}`}>
            All digital
          </Link>
          {types.map((row) => (
            <Link
              key={row.id}
              href={`/digital?type=${row.code}`}
              className={`rounded-full border px-4 py-2 text-xs font-extrabold ${type === row.code ? "border-[#FF3F6C] bg-[#D61C4E] hover:bg-[#C21847] text-white" : "border-[#EAEAEC] bg-white text-[#535766] hover:border-[#FF3F6C]"}`}
            >
              {typeIcon[row.code] ?? "✦"} {row.nameEn} <span className="ml-1 opacity-60">{row.count}</span>
            </Link>
          ))}
        </div>

        <div className="mt-6 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-extrabold tracking-[-.02em] text-[#282C3F]">{activeType ? activeType.nameEn : "All digital products"}</h2>
            <p className="mt-1 text-xs text-[#5F636E]">{total} product{total === 1 ? "" : "s"} available{activeType?.description ? ` · ${activeType.description}` : ""}</p>
          </div>
          <span className="hidden text-[11px] font-bold text-[#03A685] sm:block">● Approved catalogue only</span>
        </div>

        {products.length ? (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {products.map((product) => {
              const from = Math.min(...product.plans.map((plan) => plan.pricePaisa));
              const discount = product.compareAtPricePaisa && product.compareAtPricePaisa > product.pricePaisa
                ? Math.round(((product.compareAtPricePaisa - product.pricePaisa) / product.compareAtPricePaisa) * 100)
                : 0;
              return (
                <Link key={product.id} href={`/digital/${product.slug}`} className="group overflow-hidden rounded-[6px] border border-[#EAEAEC] bg-white transition hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(40,44,63,.08)]">
                  <div className="flex h-[132px] items-center justify-center bg-gradient-to-br from-[#FFF0F4] to-[#F7F1FF] text-5xl">
                    {product.imageUrl ? <img src={product.imageUrl} alt={product.nameEn} className="h-full w-full object-cover" /> : (typeIcon[product.type.code] ?? "✦")}
                  </div>
                  <div className="p-4">
                    <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.1em] text-[#C21847]">
                      <span>{product.type.nameEn}</span>
                      {discount > 0 && <span className="rounded bg-[#FFF0F4] px-1.5 py-0.5">{discount}% off</span>}
                    </div>
                    <h3 className="mt-1.5 line-clamp-2 text-sm font-extrabold leading-5 text-[#282C3F] group-hover:text-[#C21847]">{product.nameEn}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#535766]">{product.shortDescription}</p>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-extrabold text-[#282C3F]">{formatTaka(from)}</p>
                        {product.compareAtPricePaisa && <p className="text-[11px] text-[#5F636E] line-through">{formatTaka(product.compareAtPricePaisa)}</p>}
                      </div>
                      <span className="rounded-[3px] bg-[#F5F5F6] px-2 py-1 text-[10px] font-extrabold text-[#535766]">{digitalDeliveryLabel(product.deliveryMode)}</span>
                    </div>
                    <p className="mt-2.5 text-[10.5px] font-bold text-[#5F636E]">{digitalSlaText(product.slaMinutes)}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 rounded-[6px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center">
            <p className="text-3xl">📦</p>
            <p className="mt-3 font-extrabold text-[#282C3F]">No approved digital products here yet</p>
            <p className="mt-1 text-sm text-[#535766]">ANAN publishes a digital product only after its catalogue and delivery route are approved.</p>
          </div>
        )}

        <div className="mt-10 grid gap-4 rounded-[6px] border border-[#EAEAEC] bg-white p-5 sm:grid-cols-3">
          {[
            { title: "ANAN-held stock", body: "Gift-card and licence codes are issued from stock ANAN holds, after payment verification." },
            { title: "Supplier routes", body: supplierText },
            { title: "Visible after review", body: "Only approved digital products are listed here; availability is confirmed on each product page." },
          ].map((item) => (
            <div key={item.title}>
              <p className="text-xs font-extrabold text-[#282C3F]">{item.title}</p>
              <p className="mt-1 text-xs leading-5 text-[#535766]">{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
