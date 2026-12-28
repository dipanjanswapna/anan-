import { ShipmentDetail } from "@/components/shipment-detail";
export const metadata = { title: "Shipment — ANAN Seller Centre", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ sellerOrderId: string }> }) {
  const { sellerOrderId } = await params;
  return <ShipmentDetail scope="seller" sellerOrderId={sellerOrderId} />;
}
