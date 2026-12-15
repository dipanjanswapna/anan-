import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Privacy Policy",
  description: "What ANAN collects, how it uses your data, and the choices you have on ANAN.",
  alternates: { canonical: "/privacy" },
};

const sections = [
  {
    id: "overview",
    title: "Overview",
    blocks: [
      "ANAN is a marketplace where independent sellers offer products. This page describes what data ANAN collects when you use the site, how the data is used, and the choices you have. It describes the current platform behaviour only.",
    ],
  },
  {
    id: "information-we-collect",
    title: "Information we collect",
    blocks: [
      "Account details you provide: phone number, optional email address and name.",
      "Order and delivery details: addresses you add, orders, return requests and support history.",
      "Seller details: information needed for a seller account and to fulfil orders.",
      "Product images and media you upload, with the alt text you give them.",
    ],
  },
  {
    id: "how-we-use",
    title: "How we use your information",
    blocks: [
      "To create and sign you in, and to keep your session secure.",
      "To show your cart, check out orders, split an order into seller orders and track delivery.",
      "To run seller reviews and product reviews you submit.",
      "To send order, return and payment status updates you asked for.",
    ],
  },
  {
    id: "cookies",
    title: "Cookies",
    blocks: [
      "ANAN uses cookies to keep you signed in, remember your cart and improve the site.",
      "You choose with the cookie banner: accept all, reject non-essential cookies, or pick each category. Necessary cookies (sign-in session, cart, checkout and security) are always allowed.",
      "The consent choice is stored in your browser and in a cookie so the next visit knows your choice.",
    ],
  },
  {
    id: "media-and-images",
    title: "Product images and media",
    blocks: [
      "Product images are checked for a real image signature (JPEG, PNG, WebP or AVIF) before they are stored.",
      "Image sizes are capped at 10 MB. A file that is not a valid image, or too large, is refused.",
      "When object storage is configured, images are stored there; otherwise they are stored on the API server.",
    ],
  },
  {
    id: "payments",
    title: "Payments",
    blocks: [
      "ANAN does not store your card or wallet password. Payment methods are handled on the provider's hosted page.",
      "Account sessions use hashed tokens in HTTP-only cookies. One-time codes are never shown back in plain text.",
    ],
  },
  {
    id: "your-choices",
    title: "Your choices",
    blocks: [
      "You can sign out, which revokes the current session token.",
      "You can ask about an order, a return or a refund from your account pages.",
      "If you want data deleted, contact ANAN support and we will delete it from our records.",
    ],
  },
  {
    id: "contact",
    title: "Contact",
    blocks: [
      "Open the help centre for current behaviour and contact channels.",
      "Sellers get contact details during onboarding. Product and image reviews are handled in the Admin console.",
    ],
  },
];

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <SiteHeader />
      <section className="border-b border-[#EAEAEC] bg-white">
        <div className="container-shell py-9 sm:py-12">
          <nav aria-label="Breadcrumb" className="text-[11px] font-semibold text-[#a097ad]">
            <Link href="/" className="hover:text-brand-600">Home</Link>
            <span className="mx-1.5" aria-hidden>/</span>
            <span className="text-[#655873]">Privacy Policy</span>
          </nav>
          <p className="mt-4 text-[10px] font-bold uppercase tracking-[.2em] text-brand-600">Legal</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-[-1.2px] text-[#26183c] sm:text-[40px]">Privacy Policy</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[#8f849e]">What ANAN collects, how it uses your data, and the choices you have.</p>
        </div>
      </section>

      <section className="container-shell py-9 sm:py-12">
        <div className="max-w-3xl space-y-8">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-32">
              <h2 className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-[#26183c]">
                <ShieldCheck size={18} className="text-[#D61C4E]" aria-hidden /> {section.title}
              </h2>
              <div className="mt-3 space-y-3">
                {section.blocks.map((block, index) => (
                  <p key={index} className="text-sm leading-6 text-[#756987]">{block}</p>
                ))}
              </div>
            </section>
          ))}
          <p className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 text-[11px] leading-5 text-[#8f849e]">
            Terms, the seller agreement and the cookie policy are being prepared for public launch. This page describes current platform behaviour only; it is not a substitute for the published legal documents.
          </p>
        </div>
      </section>
      <SiteFooter />
    </main>
  );
}
