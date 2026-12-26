import Link from "next/link";
import { ArrowLeft, BadgeCheck, ChartNoAxesCombined, PackageCheck, ShieldCheck } from "lucide-react";
import { SellerApplicationForm } from "@/components/seller-application-form";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${apiUrl}${path}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export const metadata = {
  title: "Sell on ANAN — Grow your business",
  description: "Apply to become an ANAN seller and reach customers across Bangladesh.",
  alternates: { canonical: "/sell" },
};

const benefits = [
  { icon: ChartNoAxesCombined, title: "Reach more customers", detail: "Introduce your products to shoppers across Bangladesh." },
  { icon: PackageCheck, title: "Manage your store", detail: "A dedicated seller workspace is part of the upcoming platform." },
  { icon: ShieldCheck, title: "A trusted marketplace", detail: "Seller and product approval help build customer confidence." },
];

export default async function SellOnAnanPage() {
  const [config, categories] = await Promise.all([
    fetchJson<{ enabled: boolean; available: boolean; phoneRequired: boolean; otpEnabled: boolean; waitingListEnabled: boolean; message: string }>("/seller-onboarding/public-config"),
    fetchJson<Array<{ id: string; nameEn: string; slug: string }>>("/catalog/categories"),
  ]);
  return (
    <main className="min-h-screen bg-[var(--color-bg-page)] lg:h-dvh lg:overflow-hidden lg:grid lg:grid-cols-[.85fr_1.15fr]">
      {/* Marketing column — scrolls on its own on desktop, stacks on mobile. */}
      <div className="px-4 py-6 sm:px-6 lg:h-dvh lg:overflow-y-auto lg:px-10 lg:py-10 xl:px-14">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[.06em] text-[var(--color-brand-hover)]"
        >
          <ArrowLeft size={14} aria-hidden /> Back to ANAN
        </Link>

        <div className="mt-6 max-w-[460px]">
          <span className="inline-flex items-center gap-2 rounded-[4px] bg-[var(--color-brand-tint)] px-3 py-2 text-[10.5px] font-bold uppercase tracking-[.12em] text-[var(--color-brand-hover)]">
            <BadgeCheck size={13} aria-hidden /> Seller partner programme
          </span>

          <h1 className="mt-5 text-[30px] font-black leading-[1.05] tracking-[-1.2px] text-[var(--color-text-main)] sm:text-[38px] lg:text-[40px]">
            Your business deserves a bigger stage.
          </h1>
          <p className="mt-4 text-[13.5px] leading-6 text-[var(--color-text-sub)]">
            Apply to join ANAN&apos;s multi-vendor marketplace. Share a few details about your business and our team will guide you through verification.
          </p>

          <ul className="mt-7 space-y-4">
            {benefits.map((item) => (
              <li key={item.title} className="flex gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] border border-[var(--color-border)] bg-white text-[var(--color-brand-hover)] shadow-[var(--shadow-nav)]">
                  <item.icon size={18} aria-hidden />
                </span>
                <div>
                  <h2 className="text-[13px] font-bold text-[var(--color-text-main)]">{item.title}</h2>
                  <p className="mt-1 text-[11.5px] leading-5 text-[var(--color-text-sub)]">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Form column — scrolls internally on desktop. */}
      <div className="px-4 pb-10 pt-2 sm:px-6 lg:h-dvh lg:overflow-y-auto lg:px-8 lg:py-8 xl:px-12">
        <div className="mx-auto w-full max-w-[620px]">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--color-brand-hover)]">Get started</p>
              <h2 className="mt-1.5 text-[22px] font-extrabold leading-tight text-[var(--color-text-main)] sm:text-[24px]">
                Apply to sell on ANAN
              </h2>
              <p className="mt-1.5 text-[12px] leading-5 text-[var(--color-text-sub)]">
                No subscription fee. Seller approval is required before selling.
              </p>
            </div>
            <Link
              href="/seller/login"
              className="inline-flex h-9 items-center rounded-[4px] border border-[var(--color-border-dark)] px-3 text-[11px] font-bold uppercase tracking-[.05em] text-[var(--color-text-main)] transition hover:border-[var(--color-text-main)]"
            >
              Seller sign in
            </Link>
          </div>
          <div className="rounded-[4px] border border-[var(--color-border)] bg-white p-5 shadow-[var(--shadow-nav)] sm:p-7">
            <SellerApplicationForm config={config} categories={categories ?? []} />
          </div>
        </div>
      </div>
    </main>
  );
}