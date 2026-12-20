import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth-layout";
import { deliverySummary, getCommercePolicy } from "@/lib/commerce-policy";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { GoogleOneTap } from "@/components/google-one-tap";
import { currentViewer, homeForRole } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sign in — ANAN",
  description: "Sign in securely to your ANAN account with email or mobile and password, or continue with Google.",
  robots: { index: false, follow: false },
};

const safeNext = (value: string | string[] | undefined) => {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate && candidate.startsWith("/") && !candidate.startsWith("//") ? candidate : "/account";
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const viewer = await currentViewer();
  if (viewer) redirect(homeForRole(viewer.role, safeNext(params.next)));
  const commerce = await getCommercePolicy();
  return (
    <AuthLayout
      deliveryDetail={deliverySummary(commerce)}
      heading="Welcome back."
      subheading="Sign in securely to your ANAN account."
    >
      <PasswordAuthForm mode="signin" nextPath={safeNext(params.next)} />
      <GoogleOneTap clientId={process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ""} nextPath={safeNext(params.next)} />
    </AuthLayout>
  );
}
