"use client";

import Link from "next/link";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { ShieldCheck, Sparkles, Truck } from "lucide-react";

const benefits = [
  { icon: Truck, title: "Delivered nationwide", detail: "Delivery confirmed at checkout" },
  { icon: ShieldCheck, title: "Reviewed sellers", detail: "Every store approved before listing" },
  { icon: Sparkles, title: "One calm place", detail: "Cart, wishlist and orders together" },
];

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
    <main className="auth-page min-h-screen bg-[var(--color-bg-page)] lg:h-dvh lg:overflow-hidden lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Marketing panel — fixed on desktop, hidden on mobile. */}
      <aside className="relative isolate hidden overflow-hidden bg-[linear-gradient(160deg,#1a1d2e_0%,var(--color-text-main)_45%,var(--color-brand-600)_100%)] lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:overflow-hidden lg:p-14 xl:p-20">
        <img
          src="https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1200&q=80"
          alt="Curated clothing in soft natural light"
          className="absolute inset-0 -z-20 h-full w-full object-cover auth-kenburns"
        />
        <div
          className="absolute inset-0 -z-10 bg-[linear-gradient(160deg,rgba(40,44,63,0.94)_0%,rgba(40,44,63,0.80)_52%,rgba(255,63,108,0.74)_100%)]"
          aria-hidden
        />
        <span className="auth-orb auth-orb-1" aria-hidden />
        <span className="auth-orb auth-orb-2" aria-hidden />

        <Link href="/" className="relative flex w-fit items-center gap-2 text-white auth-rise" aria-label="ANAN home">
          <span
            className="grid h-9 w-9 place-items-center rounded bg-[linear-gradient(135deg,var(--color-brand-600)_0%,var(--color-offer)_100%)] text-[18px] font-black leading-none text-white"
            aria-hidden
          >
            A
          </span>
          <span className="text-[20px] font-extrabold uppercase leading-none tracking-[-.5px]">ANAN</span>
        </Link>

        <div className="relative max-w-[460px]">
          <p className="text-[11px] font-semibold uppercase tracking-[.25em] text-[var(--color-brand-tint)] auth-rise auth-rise-1">The ANAN marketplace</p>
          <h1 className="mt-4 text-[32px] font-black leading-[1.05] tracking-[-1.2px] text-white xl:text-[32px] auth-rise auth-rise-2">
            Everyday things,
            <br />
            beautifully found.
          </h1>
          <p className="mt-4 text-[13px] leading-6 text-white/70 auth-rise auth-rise-3">
            Sign in to keep your cart, wishlist and delivery details together — one account for shopping and selling.
          </p>
          <ul className="mt-8 space-y-3.5">
            {benefits.map((benefit, index) => {
              const detail = benefit.title === "Delivered nationwide" ? deliveryDetail : benefit.detail;
              return (
                <li
                  key={benefit.title}
                  className="flex items-start gap-3 auth-rise"
                  style={{ animationDelay: `${0.28 + index * 0.08}s` }}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded border border-white/20 bg-white/10 text-white transition hover:bg-white/20">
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

        <p className="relative text-[10.5px] font-medium text-white/50 auth-fade">Bangladesh · BDT ৳ · English / বাংলা</p>
      </aside>

      {/* Form column — scrolls internally on desktop, page scrolls on mobile. */}
      <section className="flex min-h-screen flex-col bg-[var(--color-bg-page)] lg:h-dvh lg:overflow-hidden">
        <header className="container-shell flex items-center justify-between gap-3 border-b border-[var(--color-border)] py-4">
          <Link href="/" className="flex items-center gap-2 lg:invisible" aria-label="ANAN home">
            <span
              className="grid h-8 w-8 place-items-center rounded bg-[linear-gradient(135deg,var(--color-brand-600)_0%,var(--color-offer)_100%)] text-[16px] font-black leading-none text-white"
              aria-hidden
            >
              A
            </span>
            <span className="text-[20px] font-extrabold uppercase leading-none tracking-[-.5px] text-[var(--color-text-main)]">ANAN</span>
          </Link>
          <Link
            href="/products"
            className="text-[11px] font-bold uppercase tracking-[.06em] text-[var(--color-text-sub)] transition hover:text-[var(--color-brand-hover)]"
          >
            Continue shopping →
          </Link>
        </header>

        <div className="flex flex-1 overflow-y-auto px-4 pb-10 pt-8 sm:px-6 lg:px-10">
          <motion.div className="m-auto w-full max-w-[460px]" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: "easeOut", delay: 0.05 }}>
            <motion.div className="mb-6" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: "easeOut" }}>
              <h2 className="text-[24px] font-bold leading-tight text-[var(--color-text-main)] sm:text-[24px]">{heading}</h2>
              <p className="mt-1.5 text-[12.5px] leading-6 text-[var(--color-text-sub)]">{subheading}</p>
            </motion.div>
            {children}
          </motion.div>
        </div>

        <footer className="container-shell flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] py-4 text-[10.5px] text-[var(--color-text-muted)]">
          <span>© 2026 ANAN</span>
          <span className="flex items-center gap-4">
            <Link href="/help#privacy" className="hover:text-[var(--color-brand-hover)]">Privacy</Link>
            <Link href="/help#returns" className="hover:text-[var(--color-brand-hover)]">Returns</Link>
            <Link href="/help" className="hover:text-[var(--color-brand-hover)]">Help</Link>
          </span>
        </footer>
      </section>
    </main>
  );
}