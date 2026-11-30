import Link from "next/link";
import type { ReactNode } from "react";
import { BadgeCheck, PackageCheck, ShieldCheck, Store, Truck } from "lucide-react";

const copy = {
  admin: {
    suffix: "Admin console",
    eyebrow: "ANAN operations",
    headline: ["Marketplace trust,", "held to a standard."],
    blurb: "A staff-only workspace for reviewing listings, moderating images and keeping customer orders and refunds honest.",
    points: [
      { icon: ShieldCheck, title: "Every decision is logged", detail: "Reviews are attributed to the signed-in staff session." },
      { icon: BadgeCheck, title: "Approvals are explicit", detail: "Listings and photography are approved separately." },
      { icon: Truck, title: "Refunds stay evidence-based", detail: "Only verified external payouts are recorded." },
    ],
  },
  seller: {
    suffix: "Seller Centre",
    eyebrow: "ANAN Seller Centre",
    headline: ["Your shop,", "run with clarity."],
    blurb: "Accept orders, manage listings and answer return requests from one calm workspace built for ANAN sellers.",
    points: [
      { icon: Store, title: "Your own storefront", detail: "Approved products appear in the public catalogue." },
      { icon: PackageCheck, title: "Clear review status", detail: "See exactly what is live, in review or needs work." },
      { icon: ShieldCheck, title: "Fair after-sales", detail: "Review customer returns with the details in front of you." },
    ],
  },
} as const;

export function StaffAuthLayout({
  app,
  heading,
  subheading,
  children,
  footer,
}: {
  app: "admin" | "seller";
  heading: string;
  subheading: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const config = copy[app];
  const admin = app === "admin";

  return (
    <main className="min-h-screen bg-white">
      <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
        <aside className={`relative hidden flex-col justify-between overflow-hidden p-12 lg:flex xl:p-16 ${admin ? "bg-[#282C3F] text-white" : "bg-[#282C3F] text-white"}`}>
          <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/10" aria-hidden />
          <div className="absolute -right-10 top-10 h-52 w-52 rounded-full border border-white/10" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 h-40 bg-[linear-gradient(180deg,transparent,rgba(255,63,108,0.18))]" aria-hidden />

          <Link href="/" className="relative flex w-fit items-center gap-2.5" aria-label="ANAN home">
            <span className="grid h-9 w-9 place-items-center rounded-[4px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-[17px] font-black leading-none text-white" aria-hidden>A</span>
            <span className="min-w-0">
              <span className="block text-[19px] font-extrabold uppercase leading-none tracking-[.02em] text-white">ANAN</span>
              <span className="mt-1 block text-[9px] font-bold uppercase leading-none tracking-[.18em] text-white/50">{config.suffix}</span>
            </span>
          </Link>

          <div className="relative max-w-[430px]">
            <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF8FA6]">{config.eyebrow}</p>
            <h1 className="mt-3 text-[36px] font-extrabold leading-[1.12] tracking-[-.02em] xl:text-[42px]">
              {config.headline[0]}
              <br />
              {config.headline[1]}
            </h1>
            <p className="mt-4 text-[12.5px] leading-6 text-white/65">{config.blurb}</p>
            <ul className="mt-8 space-y-3.5">
              {config.points.map((point) => (
                <li key={point.title} className="flex items-start gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[4px] border border-white/15 bg-white/5 text-[#FF8FA6]">
                    <point.icon size={15} aria-hidden />
                  </span>
                  <span>
                    <span className="block text-[12px] font-bold text-white">{point.title}</span>
                    <span className="mt-0.5 block text-[10.5px] leading-5 text-white/55">{point.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="relative text-[10.5px] font-medium text-white/45">Bangladesh · BDT ৳ · English / বাংলা</p>
        </aside>

        <section className="flex min-h-screen flex-col bg-white">
          <header className="flex items-center justify-between gap-3 border-b border-[#EAEAEC] px-2 py-4 sm:px-5">
            <Link href="/" className="flex items-center gap-2 lg:invisible" aria-label="ANAN home">
              <span className="grid h-8 w-8 place-items-center rounded-[4px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-[15px] font-black leading-none text-white" aria-hidden>A</span>
              <span className="text-[18px] font-extrabold uppercase leading-none tracking-[.02em] text-[#282C3F]">ANAN</span>
            </Link>
            <div className="flex items-center gap-4 text-[10.5px] font-bold uppercase tracking-[.06em]">
              <Link href={admin ? "/seller/login" : "/admin/login"} className="text-[#535766] transition hover:text-[#FF3F6C]">
                {admin ? "Seller sign in" : "Admin sign in"}
              </Link>
              <Link href="/" className="text-[#282C3F] transition hover:text-[#FF3F6C]">Storefront →</Link>
            </div>
          </header>

          <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
            <div className="w-full max-w-[420px]">
              <div className="mb-6">
                <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">{config.suffix}</p>
                <h2 className="mt-1.5 text-[24px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[27px]">{heading}</h2>
                <p className="mt-1.5 text-[12.5px] leading-6 text-[#535766]">{subheading}</p>
              </div>
              {children}
              {footer}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEC] px-4 py-4 text-[10.5px] text-[#94969F] sm:px-6">
            <span>© 2026 ANAN · {config.suffix}</span>
            <span className="flex items-center gap-4">
              <Link href="/help" className="hover:text-[#FF3F6C]">Help</Link>
              <Link href="/help#privacy" className="hover:text-[#FF3F6C]">Privacy</Link>
            </span>
          </footer>
        </section>
      </div>
    </main>
  );
}
