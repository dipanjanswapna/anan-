import { redirect } from "next/navigation";
import { AdminPasswordForm } from "@/components/admin-password-form";
import { CustomerAuthForm } from "@/components/customer-auth-form";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { currentViewer } from "@/lib/session";
import { getAuthFeatures } from "@/lib/auth-features";

// Reads the session cookie: a signed-in admin skips this page.
export const dynamic = "force-dynamic";

export const metadata = { title: "Admin sign-in — ANAN", description: "Sign in to the ANAN Admin Console with your administrator email and password or your approved Google account." };

function safeNext(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/admin/login")) return "/admin";
  return raw;
}

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const viewer = await currentViewer();
  if (viewer?.role === "ADMIN" || viewer?.role === "STAFF") redirect(safeNext(params.next));
  if (viewer?.role === "SELLER") redirect("/seller/dashboard");
  const features = await getAuthFeatures();
  return (
    <StaffAuthLayout
      app="admin"
      heading="Admin sign-in."
      subheading="For the platform owner and approved ANAN staff. Sign in with your administrator email and password, or continue with your approved Google account."
    >
      <div className="mb-3">
        <AdminPasswordForm nextPath={safeNext(params.next)} />
      </div>
      {features.smsOtpEnabled ? <CustomerAuthForm mode="admin" nextPath={safeNext(params.next)} /> : null}
    </StaffAuthLayout>
  );
}
