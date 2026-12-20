"use client";

import { CustomerSecurityCenter } from "@/app/account/security/customer-security-center";

export default function SellerSecurityPage() {
  return (
    <main className="container-shell max-w-3xl py-8">
      <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#5F636E]">Seller security</p>
      <h1 className="mt-1 text-[24px] font-extrabold tracking-[-.02em] text-[#282C3F]">Security settings</h1>
      <p className="mt-1.5 text-[12.5px] leading-6 text-[#535766]">
        Manage your password, two-factor authentication, sessions and login history.
      </p>
      <div className="mt-6 space-y-4">
        <CustomerSecurityCenter />
      </div>
    </main>
  );
}