import { ShipmentLabel } from "@/components/shipment-detail";
export const metadata = { title: "Parcel label — ANAN Seller Centre", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ sellerOrderId: string }> }) {
  const { sellerOrderId } = await params;
  return <ShipmentLabel scope="seller" sellerOrderId={sellerOrderId} />;
}
