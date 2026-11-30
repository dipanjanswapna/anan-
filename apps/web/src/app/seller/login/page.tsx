import { DemoSignIn } from "@/components/demo-signin";
import { SellerOtpForm } from "@/components/seller-otp-form";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { demoLoginEnabled } from "@/lib/demo";

export const metadata = { title: "Seller sign in — ANAN", description: "Secure OTP sign in for approved ANAN sellers." };

export default function SellerLoginPage() {
  return (
    <StaffAuthLayout
      app="seller"
      heading="Seller sign-in."
      subheading="Use the verified mobile number on your approved ANAN seller account. We send a one-time code."
    >
      <SellerOtpForm />
      {demoLoginEnabled() ? (
        <div className="mt-3">
          <DemoSignIn roles={["SELLER"]} />
        </div>
      ) : null}
    </StaffAuthLayout>
  );
}
