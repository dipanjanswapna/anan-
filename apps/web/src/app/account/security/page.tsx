"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChangePhoneForm, PhoneVerificationPanel } from "@/components/phone-verification";
import { EmailVerificationSection } from "./EmailVerificationSection";
import { CustomerSecurityCenter } from "./customer-security-center";

type Profile = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  phoneVerifiedAt: string | null;
  emailVerifiedAt?: string | null;
  hasPassword?: boolean;
  role?: string | null;
};

export default function AccountSecurityPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [smsOtpEnabled, setSmsOtpEnabled] = useState(false);

  async function load() {
    const response = await fetch("/api/account/me", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/login?next=/account/security");
      return;
    }
    const data = await response.json().catch(() => ({}));
    setProfile((data.user as Profile) ?? null);
    setLoading(false);
  }

  useEffect(() => {
    void load();
    fetch("/api/auth/sms-policy", { cache: "no-store" })
      .then((response) => response.json().catch(() => ({})))
      .then((data) => setSmsOtpEnabled((data as { smsOtpEnabled?: boolean }).smsOtpEnabled === true))
      .catch(() => setSmsOtpEnabled(false));
  }, []);

  return (
    <main className="container-shell max-w-3xl py-8">
      <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#5F636E]">Account security</p>
      <h1 className="mt-1 text-[24px] font-extrabold tracking-[-.02em] text-[#282C3F]">Identity and verification</h1>
      <p className="mt-1.5 text-[12.5px] leading-6 text-[#535766]">
        One ANAN account works with both an email address and a mobile number. {smsOtpEnabled ? "A verified mobile number" : "A mobile number"} is required before you can place an order.
      </p>

      {loading ? (
        <p className="mt-6 text-[12.5px] text-[#535766]">Loading your account…</p>
      ) : (
        <div className="mt-6 space-y-4">
          <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5">
            <h2 className="text-[14px] font-extrabold text-[#282C3F]">Identity</h2>
            <dl className="mt-3 space-y-2 text-[12px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#535766]">Email</dt>
                <dd className="font-bold text-[#282C3F]">
                  {profile?.email ?? "Not added"}{" "}
                  {profile?.email ? (
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${profile.emailVerifiedAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                      {profile.emailVerifiedAt ? "VERIFIED" : "UNVERIFIED"}
                    </span>
                  ) : null}
                </dd>
              </div>
              {profile?.role ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[#535766]">Account type</dt>
                  <dd className="font-bold capitalize text-[#282C3F]">{profile.role.toLowerCase()}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#535766]">Mobile number</dt>
                <dd className="font-bold text-[#282C3F]">
                  {profile?.phone ?? "Not added"}{" "}
                  {profile?.phone ? (
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${profile?.phoneVerifiedAt ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                      {profile?.phoneVerifiedAt ? "VERIFIED" : "UNVERIFIED"}
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>
          </section>

          {profile?.email ? (
            <EmailVerificationSection
              email={profile.email}
              emailVerified={Boolean(profile.emailVerifiedAt)}
              onVerified={() => void load()}
            />
          ) : null}

          {smsOtpEnabled && profile?.phone && !profile.phoneVerifiedAt ? (
            <PhoneVerificationPanel phone={profile.phone} onVerified={() => void load()} />
          ) : null}

          <ChangePhoneForm currentPhone={profile?.phone} hasPassword={profile?.hasPassword !== false} onSaved={() => void load()} />

          <CustomerSecurityCenter />

          <p className="text-[11.5px] text-[#535766]">
            <Link href="/account" className="font-bold text-[#C21847] hover:underline">
              Back to your account
            </Link>
          </p>
        </div>
      )}
    </main>
  );
}
