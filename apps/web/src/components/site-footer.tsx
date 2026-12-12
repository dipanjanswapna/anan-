import Link from "next/link";
import { BadgeCheck, Instagram, RotateCcw, ShieldCheck, Youtube } from "lucide-react";
import { getCmsNavigation } from "@/lib/cms";
import { deliverySummary, getCommercePolicy, paymentSummary } from "@/lib/commerce-policy";

const groups = [
  {
    title: "Online shopping",
    links: [
      { label: "Fashion — Men", href: "/categories/men" },
      { label: "Fashion — Women", href: "/categories/women" },
      { label: "Kids", href: "/categories/kids" },
      { label: "Electronics", href: "/categories/electronics" },
      { label: "Beauty", href: "/categories/beauty" },
      { label: "All categories", href: "/categories" },
    ],
  },
  {
    title: "Customer policies",
    links: [
      { label: "Contact us", href: "/help#contact" },
      { label: "FAQs", href: "/help" },
      { label: "Track your order", href: "/orders" },
      { label: "Shipping", href: "/help#shipping" },
      { label: "Returns & refunds", href: "/help#returns" },
      { label: "Privacy & data", href: "/help#privacy" },
    ],
  },
  {
    title: "Keep in touch",
    links: [
      { label: "Social Studio", href: "/social" },
      { label: "Creator reels", href: "/social/reels" },
      { label: "Explore stores", href: "/stores" },
      { label: "Today’s deals", href: "/deals" },
      { label: "Sell on ANAN", href: "/sell" },
    ],
  },
];

const trust = [
  { icon: ShieldCheck, title: "100% original", detail: "Every seller is reviewed and approved by ANAN." },
  { icon: RotateCcw, title: "Easy returns", detail: "Request a return from your order after delivery." },
  { icon: BadgeCheck, title: "Secure payments", detail: "Payment options are confirmed live at checkout." },
];

export async function SiteFooter() {
  const [navigation, commerce] = await Promise.all([getCmsNavigation(), getCommercePolicy()]);
  const footerSettings = (navigation?.settings?.["site.footer"] ?? {}) as { aboutText?: string; copyright?: string };
  const cmsGroups = new Map<string, Array<{ id: string; labelEn: string; href: string; openInNewTab: boolean }>>();
  for (const item of navigation?.footer ?? []) {
    const group = item.groupLabel?.trim() || "More from ANAN";
    const list = cmsGroups.get(group) ?? [];
    list.push({ id: item.id, labelEn: item.labelEn, href: item.href, openInNewTab: item.openInNewTab });
    cmsGroups.set(group, list);
  }

  return (
    <footer className="border-t border-[#EAEAEC] bg-[#FAFBFC]">
      <div className="container-shell grid gap-8 py-10 sm:grid-cols-2 sm:py-12 lg:grid-cols-[1.3fr_1fr_1fr_1fr_1.1fr]">
        <div>
          <Link href="/" className="inline-flex items-center gap-2" aria-label="ANAN home">
            <span
              className="grid h-9 w-9 place-items-center rounded-[6px] bg-[linear-gradient(135deg,#FF3F6C_0%,#FF905A_100%)] text-lg font-black leading-none text-white"
              aria-hidden
            >
              A
            </span>
            <span className="text-[22px] font-extrabold uppercase leading-none tracking-[-.5px] text-[#282C3F]">ANAN</span>
          </Link>
          <p className="mt-4 max-w-[260px] text-[12px] leading-5 text-[#535766]">
            {footerSettings.aboutText ||
              "A happier way to shop. Thoughtful finds from approved sellers, honest prices and delivery across Bangladesh."}
          </p>
          <p className="mt-3 max-w-[260px] text-[11.5px] leading-5 text-[#94969F]">{paymentSummary(commerce)}</p>
          <p className="mt-1.5 max-w-[260px] text-[11.5px] leading-5 text-[#94969F]">{deliverySummary(commerce)}</p>
          <p className="mt-4 text-[11px] text-[#94969F]">Made with care in Bangladesh ♡</p>
        </div>

        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title} className="border-b border-[#EAEAEC] pb-2 sm:border-0 sm:pb-0">
            <details open>
              <summary className="flex min-h-11 items-center justify-between text-[11px] font-bold uppercase tracking-[.1em] text-[#282C3F] sm:pointer-events-none sm:min-h-0">
                {group.title}
                <span className="text-[#94969F] sm:hidden" aria-hidden>+</span>
              </summary>
              <ul className="mb-3 mt-1 space-y-2 sm:mb-0 sm:mt-4">
                {group.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className="text-[12px] text-[#535766] transition hover:text-[#FF3F6C]">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </nav>
        ))}

        <div className="border-b border-[#EAEAEC] pb-4 sm:border-0 sm:pb-0">
          <h2 className="text-[11px] font-bold uppercase tracking-[.1em] text-[#282C3F]">Experience ANAN</h2>
          <p className="mt-3 text-[11.5px] leading-5 text-[#94969F]">
            The mobile app is not published yet. Shopping works in any browser today.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link href="/social" aria-label="ANAN Social Studio" className="grid h-9 w-9 place-items-center rounded-[4px] border border-[#D4D5D9] bg-white text-[#535766] transition hover:border-[#FF3F6C] hover:text-[#FF3F6C]">
              <Instagram size={16} aria-hidden />
            </Link>
            <Link href="/social/reels" aria-label="ANAN reels" className="grid h-9 w-9 place-items-center rounded-[4px] border border-[#D4D5D9] bg-white text-[#535766] transition hover:border-[#FF3F6C] hover:text-[#FF3F6C]">
              <Youtube size={16} aria-hidden />
            </Link>
          </div>
          <div className="mt-4 space-y-2.5">
            {trust.map((item) => {
              const detail = item.title === "Secure payments" ? paymentSummary(commerce) : item.detail;
              return (
                <p key={item.title} className="flex items-start gap-2">
                  <item.icon size={15} className="mt-0.5 shrink-0 text-[#03A685]" aria-hidden />
                  <span>
                    <span className="block text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F]">{item.title}</span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-[#94969F]">{detail}</span>
                  </span>
                </p>
              );
            })}
          </div>
        </div>
      </div>

      {cmsGroups.size ? (
        <div className="border-t border-[#EAEAEC]">
          <div className="container-shell flex flex-wrap gap-x-12 gap-y-6 py-6">
            {[...cmsGroups.entries()].map(([group, links]) => (
              <nav key={group} aria-label={group} className="min-w-[140px]">
                <h2 className="text-[11px] font-bold uppercase tracking-[.1em] text-[#282C3F]">{group}</h2>
                <ul className="mt-2.5 space-y-2">
                  {links.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        {...(item.openInNewTab ? { target: "_blank", rel: "noreferrer" } : {})}
                        className="text-[12px] text-[#535766] transition hover:text-[#FF3F6C]"
                      >
                        {item.labelEn}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
            {(navigation?.footerLegal?.length ?? 0) > 0 ? (
              <nav aria-label="Legal" className="min-w-[140px]">
                <h2 className="text-[11px] font-bold uppercase tracking-[.1em] text-[#282C3F]">Legal</h2>
                <ul className="mt-2.5 space-y-2">
                  {navigation?.footerLegal.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} className="text-[12px] text-[#535766] transition hover:text-[#FF3F6C]">
                        {item.labelEn}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="border-t border-[#EAEAEC]">
        <div className="container-shell flex flex-col gap-2 py-4 text-[10.5px] text-[#94969F] sm:flex-row sm:items-center sm:justify-between">
          <span>{footerSettings.copyright || "© 2026 ANAN. All rights reserved."}</span>
          <span>Bangladesh · BDT ৳ · English / বাংলা</span>
        </div>
      </div>
    </footer>
  );
}
