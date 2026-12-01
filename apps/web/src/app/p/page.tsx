import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const dynamicParams = false;

export default function PIndexPage() {
  redirect("/products");
}
