import type { MetadataRoute } from "next";
import { absolute } from "@/lib/seo";

/**
 * Public pages AI assistants and search engines may read.
 * Private app pages (account, admin, seller, checkout, orders, chat…)
 * stay blocked for every bot, including AI bots.
 */
const publicAllow = ["/", "/products", "/categories", "/stores", "/digital", "/blog", "/deals", "/sell", "/help", "/llms.txt", "/sitemap.xml"];

const privateDisallow = [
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
];

/**
 * AI assistants that may read ANAN to answer questions about the shop,
 * show products in AI search, or (for training bots) learn from public pages.
 * One shared rule: public pages yes, private pages never.
 */
const aiUserAgents = [
  // OpenAI — ChatGPT training, ChatGPT search, and user-triggered fetch
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  // Google AI — Gemini / AI Overviews training signal
  "Google-Extended",
  // Anthropic — Claude training, Claude search, Claude user fetch
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "anthropic-ai",
  // Meta AI
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "FacebookBot",
  // Apple Intelligence
  "Applebot",
  "Applebot-Extended",
  // Perplexity AI search
  "PerplexityBot",
  "Perplexity-User",
  // Common Crawl (feeds many AI models), Cohere, DuckDuckGo AI, You.com, Mistral
  "CCBot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "DuckAssistBot",
  "YouBot",
  "MistralAI-User",
  "Amazonbot",
];

const searchUserAgents = ["Googlebot", "Bingbot", "DuckDuckBot", "YandexBot", "MojeekBot"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: publicAllow,
        disallow: privateDisallow,
      },
      {
        userAgent: searchUserAgents,
        allow: publicAllow,
        disallow: privateDisallow,
      },
      {
        // AI assistants: welcome on public pages, same private blocks as everyone.
        // They get the live summary at /llms.txt instead of guessing.
        userAgent: aiUserAgents,
        allow: publicAllow,
        disallow: privateDisallow,
      },
      {
        // Known abusive scraper with no search or AI-assistant benefit.
        userAgent: "Bytespider",
        disallow: "/",
      },
    ],
    sitemap: absolute("/sitemap.xml"),
    host: absolute("/").replace(/\/$/, ""),
  };
}
