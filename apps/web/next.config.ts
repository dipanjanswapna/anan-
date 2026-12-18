import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

/**
 * Browser hardening headers for every Next.js response.
 *
 * The CSP keeps the current app working: Next.js injects inline bootstrap
 * scripts/styles, and product media can come from HTTPS object storage. The
 * API has its own Helmet headers; nginx only forwards these headers unchanged.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://accounts.google.com${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "object-src 'none'",
  "worker-src 'self' blob:",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  webpack(config) {
    // `@openuidev/react-headless` imports the optional `ai` peer only for its
    // `vercelAIAdapter`. The Admin assistant uses `fetchLLM` with
    // `openAIMessageFormat` and never calls that adapter, so map the optional
    // peer to an empty module instead of shipping an unused SDK.
    config.resolve = config.resolve ?? {};
    config.resolve.alias = { ...(config.resolve.alias ?? {}), ai: false };
    return config;
  },
};

export default nextConfig;
