import Link from "next/link";
import { redirect } from "next/navigation";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { SellerOtpForm } from "@/components/seller-otp-form";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { currentViewer } from "@/lib/session";
import { getAuthFeatures } from "@/lib/auth-features";

// Reads the session cookie: a signed-in seller skips this page.
export const dynamic = "force-dynamic";

export const metadata = { title: "Seller sign in — ANAN", description: "Sign in to the ANAN Seller Centre with your email or mobile number and password." };

export default async function SellerLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const viewer = await currentViewer();
  if (viewer?.role === "SELLER") redirect("/seller/dashboard");
  if (viewer?.role === "ADMIN" || viewer?.role === "STAFF") redirect("/admin");
  const raw = params.code;
  const features = await getAuthFeatures();
  const codeMode = features.smsOtpEnabled && (Array.isArray(raw) ? raw[0] : raw) === "1";
  return (
    <StaffAuthLayout
      app="seller"
      heading="Seller sign-in."
      subheading={features.smsOtpEnabled ? "Use the email address or mobile number on your approved ANAN seller account with your password. A one-time SMS code also works." : "Use the email address or mobile number on your approved ANAN seller account with your password."}
    >
      {codeMode ? (
        <>
          <SellerOtpForm />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href="/seller/login" className="font-bold text-[#C21847] hover:underline">
              Use a password instead
            </Link>
          </p>
        </>
      ) : (
        <>
          <PasswordAuthForm mode="signin" workspace="SELLER" nextPath="/seller/dashboard" smsEnabled={features.smsOtpEnabled} />
          {features.smsOtpEnabled ? (
            <p className="mt-3 text-center text-[11.5px] text-[#535766]">
              <Link href="/seller/login?code=1" className="font-bold text-[#C21847] hover:underline">
                Sign in with a one-time SMS code
              </Link>
            </p>
          ) : null}
        </>
      )}
    </StaffAuthLayout>
  );
}
