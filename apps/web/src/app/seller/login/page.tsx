import Link from "next/link";
import { redirect } from "next/navigation";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { StaffAuthLayout } from "@/components/workspace/staff-auth-layout";
import { currentViewer } from "@/lib/session";
import { getAuthFeatures } from "@/lib/auth-features";

// Reads the session cookie: a signed-in seller skips this page.
export const dynamic = "force-dynamic";

export const metadata = { title: "Seller sign in — ANAN", description: "Sign in to the ANAN Seller Centre with your email or mobile number and password." };

export default async function SellerLoginPage() {
  const viewer = await currentViewer();
  if (viewer?.role === "SELLER") redirect("/seller/dashboard");
  if (viewer?.role === "ADMIN" || viewer?.role === "STAFF") redirect("/admin");
  const features = await getAuthFeatures();
  return (
    <StaffAuthLayout
      app="seller"
      heading="Seller sign-in."
      subheading="Use the email address or mobile number on your approved ANAN seller account with your password."
    >
      <PasswordAuthForm mode="signin" workspace="SELLER" nextPath="/seller/dashboard" smsEnabled={false} />
    </StaffAuthLayout>
  );
}
