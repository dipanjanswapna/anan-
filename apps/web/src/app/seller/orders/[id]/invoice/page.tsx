import { InvoiceView } from "@/components/invoice-view";

export const metadata = { title: "Order invoice — ANAN Seller Centre" };

export default async function SellerInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceView source="seller" id={id} />;
}
