import Link from "next/link";
import { redirect } from "next/navigation";
import { DemoSignIn } from "@/components/demo-signin";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { SellerOtpForm } from "@/components/seller-otp-form";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { demoLoginEnabled } from "@/lib/demo";
import { currentViewer } from "@/lib/session";

// Reads the session cookie: a signed-in seller skips this page.
export const dynamic = "force-dynamic";

export const metadata = { title: "Seller sign in — ANAN", description: "Sign in to the ANAN Seller Centre with your email or mobile number and password." };

export default async function SellerLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const viewer = await currentViewer();
  if (viewer?.role === "SELLER") redirect("/seller/dashboard");
  if (viewer?.role === "ADMIN" || viewer?.role === "STAFF") redirect("/admin");
  const raw = params.code;
  const codeMode = (Array.isArray(raw) ? raw[0] : raw) === "1";
  return (
    <StaffAuthLayout
      app="seller"
      heading="Seller sign-in."
      subheading="Use the email address or mobile number on your approved ANAN seller account with your password. A one-time SMS code also works."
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
          <PasswordAuthForm mode="signin" workspace="SELLER" nextPath="/seller/dashboard" />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href="/seller/login?code=1" className="font-bold text-[#C21847] hover:underline">
              Sign in with a one-time SMS code
            </Link>
          </p>
        </>
      )}
      {demoLoginEnabled() ? (
        <div className="mt-3">
          <DemoSignIn roles={["SELLER"]} />
        </div>
      ) : null}
    </StaffAuthLayout>
  );
}
