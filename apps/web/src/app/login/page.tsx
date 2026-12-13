import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthLayout } from "@/components/auth-layout";
import { deliverySummary, getCommercePolicy } from "@/lib/commerce-policy";
import { CustomerAuthForm } from "@/components/customer-auth-form";
import { DemoSignIn } from "@/components/demo-signin";
import { PasswordAuthForm } from "@/components/password-auth-form";
import { demoLoginEnabled } from "@/lib/demo";
import { currentViewer, homeForRole } from "@/lib/session";

// The page reads the session cookie, so it must never be cached as static.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sign in — ANAN",
  description: "Sign in to ANAN with your email address or mobile number and password.",
  robots: { index: false, follow: false } };

const safeNext = (value: string | string[] | undefined) => {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate && candidate.startsWith("/") && !candidate.startsWith("//") ? candidate : "/account";
};

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // A signed-in visitor never sees the sign-in form again. Send them where the
  // link promised to go, or to the home page of their role.
  const viewer = await currentViewer();
  if (viewer) redirect(homeForRole(viewer.role, safeNext(params.next)));
  const commerce = await getCommercePolicy();
  const codeMode = one(params.code) === "1";
  return (
    <AuthLayout deliveryDetail={deliverySummary(commerce)}
      heading="Welcome back."
      subheading="Sign in with your email address or mobile number and password. A one-time SMS code also works."
    >
      {codeMode ? (
        <>
          <CustomerAuthForm mode="signin" nextPath={safeNext(params.next)} />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href={`/login?next=${encodeURIComponent(safeNext(params.next))}`} className="font-bold text-[#C21847] hover:underline">
              Use a password instead
            </Link>
          </p>
        </>
      ) : (
        <>
          <PasswordAuthForm mode="signin" nextPath={safeNext(params.next)} />
          <p className="mt-3 text-center text-[11.5px] text-[#535766]">
            <Link href={`/login?code=1&next=${encodeURIComponent(safeNext(params.next))}`} className="font-bold text-[#C21847] hover:underline">
              Sign in with a one-time SMS code
            </Link>
          </p>
        </>
      )}
      {demoLoginEnabled() ? (
        <div className="mt-3">
          <DemoSignIn nextPath={safeNext(params.next)} />
        </div>
      ) : null}
    </AuthLayout>
  );
}
