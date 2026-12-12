import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ANAN — Everyday shopping, made delightful",
    short_name: "ANAN",
    description: "Shop fashion, electronics, beauty, home and more from approved sellers across Bangladesh.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#7540c8",
    icons: [
      { src: siteUrl + "/icon", sizes: "32x32", type: "image/png" },
      { src: siteUrl + "/apple-icon", sizes: "180x180", type: "image/png" },
      { src: siteUrl + "/opengraph-image", sizes: "1200x630", type: "image/png" },
    ],
  };
}
