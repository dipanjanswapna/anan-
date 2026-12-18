import { AuthLayout } from "@/components/auth-layout";
import { deliverySummary, getCommercePolicy } from "@/lib/commerce-policy";
import Link from "next/link";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { getAuthFeatures } from "@/lib/auth-features";

export const metadata = {
  title: "Reset your password — ANAN",
  description: "Reset your ANAN password with a one-time code sent to your verified mobile number.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const [commerce, features] = await Promise.all([getCommercePolicy(), getAuthFeatures()]);
  return (
    <AuthLayout deliveryDetail={deliverySummary(commerce)}
      heading="Reset your password."
      subheading={features.smsOtpEnabled ? "We send a one-time code by SMS to the mobile number on your account. After the code, choose a new password." : "Password reset by SMS is switched off right now."}
    >
      {features.smsOtpEnabled ? (
        <PasswordAuthForm mode="reset" smsEnabled />
      ) : (
        <div className="rounded-[4px] border border-[#FFE2B8] bg-[#FFFBF2] p-4 text-[12px] leading-5 text-[#8A5A00]">
          <p className="font-bold">SMS reset is currently off.</p>
          <p className="mt-1">Sign in with your password instead. If you forgot it, contact ANAN support.</p>
          <Link href="/login" className="mt-3 inline-flex h-10 items-center rounded-[4px] bg-[#D61C4E] px-4 text-[11px] font-bold uppercase tracking-[.05em] text-white hover:bg-[#C21847]">
            Back to sign in
          </Link>
        </div>
      )}
    </AuthLayout>
  );
}
