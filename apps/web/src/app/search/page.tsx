import { redirect } from "next/navigation";

/**
 * Search lives on /products?q=... (the header form and structured data
 * already point there). /search is a common guess and shared-link shape,
 * so send it to the real results page instead of a 404.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.q ?? params.query ?? params.search;
  const query = Array.isArray(raw) ? raw[0] : raw;
  redirect(query ? `/products?q=${encodeURIComponent(query)}` : "/products");
}
