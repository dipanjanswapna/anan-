import { redirect } from "next/navigation";
/** Canonical shop URL is /shop/<slug>; old /stores links redirect there. */
export default async function LegacyStorePage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  redirect(`/shop/${encodeURIComponent(storeSlug)}`);
}
