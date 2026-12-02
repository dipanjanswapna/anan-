import { HeroCarousel, type HeroSlide } from "@/components/hero-carousel";

type CmsHeroSlide = {
  id: string;
  title: string;
  subtitle: string | null;
  desktopImageUrl: string;
  mobileImageUrl: string | null;
  backgroundVideoUrl: string | null;
  ctaText: string | null;
  ctaUrl: string | null;
  autoplayMs: number;
  device?: string;
};

type CmsHero = {
  heroSlides: CmsHeroSlide[];
};

async function getCmsHero() {
  try {
    const response = await fetch("/api/cms/public/home", { next: { revalidate: 30 } });
    if (!response.ok) return null;
    return (await response.json()) as CmsHero | null;
  } catch {
    return null;
  }
}

export async function CmsHero() {
  const cms = await getCmsHero();
  const slides: HeroSlide[] = (cms?.heroSlides ?? [])
    .filter((slide) => slide.desktopImageUrl)
    .map((slide): HeroSlide => ({
      id: slide.id,
      href: slide.ctaUrl ?? "/",
      image: slide.desktopImageUrl,
      imageAlt: slide.title || "Hero slide",
      label: slide.ctaText ?? "View offer",
    }));

  if (slides.length === 0) return null;
  return <HeroCarousel slides={slides} />;
}

export default CmsHero;
