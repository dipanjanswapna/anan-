import { AdminPasswordForm } from "@/components/admin-password-form";
import { CustomerAuthForm } from "@/components/customer-auth-form";
import { DemoSignIn } from "@/components/demo-signin";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { demoLoginEnabled } from "@/lib/demo";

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
