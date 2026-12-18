import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth-layout";
import { deliverySummary, getCommercePolicy } from "@/lib/commerce-policy";
import { CustomerAuthForm } from "@/components/customer-auth-form";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { GoogleOneTap } from "@/components/google-one-tap";
import { currentViewer, homeForRole } from "@/lib/session";
import { getAuthFeatures } from "@/lib/auth-features";

// The page reads the session cookie, so it must never be cached as static.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Create an account — ANAN",
  description: "Create your ANAN account with an email address or mobile number and a password.",
  robots: { index: false, follow: false } };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const safeNext = (value: string | string[] | undefined) => {
  const candidate = one(value);
  return candidate && candidate.startsWith("/") && !candidate.startsWith("//") ? candidate : "/account";
};

export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // An existing account has nothing to sign up for: continue to that account.
  const viewer = await currentViewer();
  if (viewer) redirect(homeForRole(viewer.role, safeNext(params.next)));
  const [commerce, features] = await Promise.all([getCommercePolicy(), getAuthFeatures()]);
  const codeMode = features.smsOtpEnabled && one(params.code) === "1";
  return (
    <AuthLayout deliveryDetail={deliverySummary(commerce)}
      heading="Create your account."
      subheading={features.smsOtpEnabled ? "One account with your email address or mobile number. A verified mobile number is needed before your first purchase." : "One account with your email address or mobile number. A mobile number is needed before your first purchase."}
    >
      {codeMode ? (
        <>
          <CustomerAuthForm mode="signup" nextPath={safeNext(params.next)} />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href="/signup" className="font-bold text-[#C21847] hover:underline">
              Sign up with a password instead
            </Link>
          </p>
        </>
      ) : (
        <>
          <PasswordAuthForm mode="signup" nextPath={safeNext(params.next)} smsEnabled={features.smsOtpEnabled} />
          {features.smsOtpEnabled ? (
            <p className="mt-3 text-center text-[11.5px] text-[#535766]">
              <Link href="/signup?code=1" className="font-bold text-[#C21847] hover:underline">
                Sign up with a one-time SMS code
              </Link>
            </p>
          ) : null}
        </>
      )}
      <GoogleOneTap clientId={process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ""} nextPath={safeNext(params.next)} />
    </AuthLayout>
  );
}
