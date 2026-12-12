import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck, Sparkles, Truck } from "lucide-react";

const benefits = [
  { icon: Truck, title: "Delivered nationwide", detail: "Delivery confirmed at checkout" },
  { icon: ShieldCheck, title: "Reviewed sellers", detail: "Every store approved before listing" },
  { icon: Sparkles, title: "One calm place", detail: "Cart, wishlist and orders together" },
];

/**
 * Split auth shell from the brand guidelines: white canvas, pink accent,
 * charcoal type, 4px radii. Shared by sign in, sign up and staff sign in.
 */
export function AuthLayout({
  children,
  heading,
  subheading,
  deliveryDetail = "Charges are confirmed at checkout",
}: {
  children: ReactNode;
  heading: string;
  subheading: string;
  deliveryDetail?: string;
}) {
  return (
    <main className="min-h-screen bg-white">
      <div className="grid min-h-screen lg:grid-cols-[1.02fr_1fr]">
        <aside className="relative isolate hidden overflow-hidden bg-[#282C3F] lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
          {/* intentionally: next/image rule suppressed */}
          <img
            src="https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1200&q=80"
            alt="Curated clothing in soft natural light"
            className="absolute inset-0 -z-20 h-full w-full object-cover"
          />
          <div
            className="absolute inset-0 -z-10 bg-[linear-gradient(160deg,rgba(40,44,63,0.94)_0%,rgba(40,44,63,0.80)_52%,rgba(255,63,108,0.74)_100%)]"
            aria-hidden
          />

          <Link href="/" className="flex w-fit items-center gap-2 text-white" aria-label="ANAN home">
            <span
              className="grid h-9 w-9 place-items-center rounded-[6px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-[18px] font-black leading-none text-white"
              aria-hidden
            >
              A
            </span>
            <span className="text-[22px] font-extrabold uppercase leading-none tracking-[-.5px]">ANAN</span>
          </Link>

          <div className="max-w-[430px]">
            <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#FFD9E2]">The ANAN marketplace</p>
            <h1 className="mt-3 text-[38px] font-extrabold leading-[1.1] tracking-[-1.4px] text-white xl:text-[44px]">
              Everyday things,
              <br />
              beautifully found.
            </h1>
            <p className="mt-4 text-[13.5px] leading-7 text-white/70">
              Sign in with your mobile number to keep your cart, wishlist and delivery details together — no passwords to
              remember.
            </p>
            <ul className="mt-8 space-y-3.5">
              {benefits.map((benefit) => {
              const detail = benefit.title === "Delivered nationwide" ? deliveryDetail : benefit.detail;
              return (
                <li key={benefit.title} className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] border border-white/20 bg-white/10 text-white">
                    <benefit.icon size={16} aria-hidden />
                  </span>
                  <span>
                    <span className="block text-[12.5px] font-bold text-white">{benefit.title}</span>
                    <span className="mt-0.5 block text-[11px] text-white/60">{detail}</span>
                  </span>
                </li>
              );
              })}
            </ul>
          </div>

          <p className="text-[10.5px] font-medium text-white/50">Bangladesh · BDT ৳ · English / বাংলা</p>
        </aside>

        <section className="flex min-h-screen flex-col bg-white">
          <header className="container-shell flex items-center justify-between gap-3 border-b border-[#EAEAEC] py-4">
            <Link href="/" className="flex items-center gap-2 lg:invisible" aria-label="ANAN home">
              <span
                className="grid h-8 w-8 place-items-center rounded-[6px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-[16px] font-black leading-none text-white"
                aria-hidden
              >
                A
              </span>
              <span className="text-[20px] font-extrabold uppercase leading-none tracking-[-.5px] text-[#282C3F]">ANAN</span>
            </Link>
            <Link
              href="/products"
              className="text-[11px] font-bold uppercase tracking-[.06em] text-[#535766] transition hover:text-[#FF3F6C]"
            >
              Continue shopping →
            </Link>
          </header>

          <div className="flex flex-1 items-center justify-center px-4 pb-10 pt-8 sm:px-6">
            <div className="w-full max-w-[440px]">
              <div className="mb-6">
                <h2 className="text-[24px] font-bold leading-tight text-[#282C3F] sm:text-[28px]">{heading}</h2>
                <p className="mt-1.5 text-[12.5px] leading-6 text-[#535766]">{subheading}</p>
              </div>
              {children}
            </div>
          </div>

          <footer className="container-shell flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEC] py-4 text-[10.5px] text-[#94969F]">
            <span>© 2026 ANAN</span>
            <span className="flex items-center gap-4">
              <Link href="/help#privacy" className="hover:text-[#FF3F6C]">Privacy</Link>
              <Link href="/help#returns" className="hover:text-[#FF3F6C]">Returns</Link>
              <Link href="/help" className="hover:text-[#FF3F6C]">Help</Link>
            </span>
          </footer>
        </section>
      </div>
    </main>
  );
}
