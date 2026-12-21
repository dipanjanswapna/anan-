import { AdminToolsConsole } from "@/components/admin-tools-console";

export const metadata = { title: "AI tools — ANAN Admin" };

type Props = { searchParams: Promise<{ productId?: string }> };

export default async function AdminToolsPage({ searchParams }: Props) {
  const { productId } = await searchParams;
  const initialProductId = productId && /^[a-zA-Z0-9_-]{1,64}$/.test(productId) ? productId : "";
  return <AdminToolsConsole initialProductId={initialProductId} />;
}
