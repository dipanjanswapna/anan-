import { AuthLayout } from "@/components/auth-layout";
import { deliverySummary, getCommercePolicy } from "@/lib/commerce-policy";
import { PasswordAuthForm } from "@/components/password-auth-form";

export const metadata = {
  title: "Reset your password — ANAN",
  description: "Reset your ANAN password with a one-time code sent to your verified mobile number.",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage() {
  const commerce = await getCommercePolicy();
  return (
    <AuthLayout deliveryDetail={deliverySummary(commerce)}
      heading="Reset your password."
      subheading="We send a one-time code by SMS to the mobile number on your account. After the code, choose a new password."
    >
      <PasswordAuthForm mode="reset" />
    </AuthLayout>
  );
}
