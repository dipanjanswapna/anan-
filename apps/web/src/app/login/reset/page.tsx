import { AuthLayout } from "@/components/auth-layout";
import { PasswordAuthForm } from "@/components/password-auth-form";

export const metadata = {
  title: "Reset your password — ANAN",
  description: "Reset your ANAN password with a one-time code sent to your verified mobile number.",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <AuthLayout
      heading="Reset your password."
      subheading="We send a one-time code by SMS to the mobile number on your account. After the code, choose a new password."
    >
      <PasswordAuthForm mode="reset" />
    </AuthLayout>
  );
}
