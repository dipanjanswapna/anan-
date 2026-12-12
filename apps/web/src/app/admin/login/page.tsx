import { redirect } from "next/navigation";
import { AdminPasswordForm } from "@/components/admin-password-form";
import { CustomerAuthForm } from "@/components/customer-auth-form";
import { DemoSignIn } from "@/components/demo-signin";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { demoLoginEnabled } from "@/lib/demo";
import { currentViewer } from "@/lib/session";

// Reads the session cookie: signed-in staff skip this page.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Admin sign-in — ANAN",
  description: "Sign in to the ANAN admin console with your verified staff mobile number.",
  robots: { index: false, follow: false },
};

const safeNext = (value: string | string[] | undefined) => {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate && candidate.startsWith("/admin") && !candidate.startsWith("//") ? candidate : "/admin";
};

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const viewer = await currentViewer();
  if (viewer?.role === "ADMIN" || viewer?.role === "STAFF") redirect(safeNext(params.next));
  if (viewer?.role === "SELLER") redirect("/seller/dashboard");
  return (
    <StaffAuthLayout
      app="admin"
      heading="Admin sign-in."
      subheading="For the platform owner and approved ANAN staff. Sign in with your administrator email and password, or with a verified phone number."
    >
      <div className="mb-3">
        <AdminPasswordForm nextPath={safeNext(params.next)} />
      </div>
      <CustomerAuthForm mode="admin" nextPath={safeNext(params.next)} />
      {demoLoginEnabled() ? (
        <div className="mt-3">
          <DemoSignIn roles={["ADMIN"]} nextPath={safeNext(params.next)} />
        </div>
      ) : null}
    </StaffAuthLayout>
  );
}
