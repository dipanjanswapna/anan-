import { ShipmentDetail } from "@/components/shipment-detail";
export const metadata = { title: "Shipment — ANAN Admin", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ sellerOrderId: string }> }) {
  const { sellerOrderId } = await params;
  return <ShipmentDetail scope="admin" sellerOrderId={sellerOrderId} />;
}
