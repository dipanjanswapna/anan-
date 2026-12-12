import Link from "next/link";
import { AuthLayout } from "@/components/auth-layout";
import { deliverySummary, getCommercePolicy } from "@/lib/commerce-policy";
import { CustomerAuthForm } from "@/components/customer-auth-form";
import { PasswordAuthForm } from "@/components/password-auth-form";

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
  const commerce = await getCommercePolicy();
  const codeMode = one(params.code) === "1";
  return (
    <AuthLayout deliveryDetail={deliverySummary(commerce)}
      heading="Create your account."
      subheading="One account with your email address or mobile number. A verified mobile number is needed before your first purchase."
    >
      {codeMode ? (
        <>
          <CustomerAuthForm mode="signup" nextPath={safeNext(params.next)} />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href="/signup" className="font-bold text-[#FF3F6C] hover:underline">
              Sign up with a password instead
            </Link>
          </p>
        </>
      ) : (
        <>
          <PasswordAuthForm mode="signup" nextPath={safeNext(params.next)} />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href="/signup?code=1" className="font-bold text-[#FF3F6C] hover:underline">
              Sign up with a one-time SMS code
            </Link>
          </p>
        </>
      )}
    </AuthLayout>
  );
}
