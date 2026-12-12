import type { MetadataRoute } from "next";
import { absolute } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/products", "/categories", "/stores", "/digital", "/blog", "/deals", "/sell", "/help"],
        disallow: [
          "/api/",
          "/account",
          "/admin",
          "/cart",
          "/checkout",
          "/login",
          "/seller",
          "/wishlist",
          "/orders",
          "/rider",
          "/chat",
          "/social/me",
          "/social/create",
          "/social/saved",
          "/social/notifications",
          "/social/blocked-creators",
          "/social/search",
          "/social/creator",
          "/digital/orders",
          "/digital/subscriptions",
        ],
      },
    ],
    sitemap: absolute("/sitemap.xml"),
    host: absolute("/").replace(/\/$/, ""),
  };
}
