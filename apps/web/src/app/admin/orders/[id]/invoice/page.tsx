import { InvoiceView } from "@/components/invoice-view";

export const metadata = { title: "Order invoice — ANAN Admin" };

export default async function AdminInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceView source="admin" id={id} />;
}
