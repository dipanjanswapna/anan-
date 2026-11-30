import type { Config } from "tailwindcss";

/**
 * The `brand` scale is the project-wide brand system: vibrant pink/magenta on a
 * white canvas with charcoal ink (see docs/brand/brand-guidelines.md). Every
 * surface — storefront, Seller Centre, Admin, Social Studio — reads these
 * classes, so a colour change belongs here rather than in page-level hexes.
 */
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#FFF0F4",
          100: "#FFE1E9",
          200: "#FFC9D7",
          300: "#FFA8BE",
          400: "#FF7C9C",
          500: "#FF527B",
          600: "#FF3F6C",
          700: "#E6325C",
          800: "#C4254C",
          900: "#9E1B3C"
        },
        ink: "#282C3F"
      },
      boxShadow: {
        soft: "0 2px 16px 4px rgba(40, 44, 63, 0.07)"
      },
      fontFamily: {
        sans: ["var(--font-inter)", "var(--font-bengali)", "sans-serif"]
      }
    }
  },
  plugins: []
};

export default config;
