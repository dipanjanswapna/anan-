import { CourierConfig } from "@/components/courier-config";
export const metadata = { title: "Courier config — ANAN Seller Centre", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  return <CourierConfig scope="seller" partnerKey={provider} />;
}
