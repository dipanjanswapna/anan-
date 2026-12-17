import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata = {
  title: "ব্যবহার নির্দেশিকা | ANAN",
  description: "ANAN-এ কেনাকাটা, অর্ডার, রিটার্ন এবং বিক্রেতা হিসেবে শুরু করার বাংলা নির্দেশিকা।",
  alternates: { canonical: "/user-manual" },
};

const sections = [
  {
    id: "account",
    title: "১. অ্যাকাউন্ট তৈরি ও প্রবেশ",
    steps: [
      <><Link href="/signup" className="font-semibold text-brand-700 underline">সাইন আপ</Link> পেজে গিয়ে ফর্ম পূরণ করুন এবং ফোন নম্বর যাচাইয়ের নির্দেশনা অনুসরণ করুন। অর্ডার করতে অ্যাকাউন্ট প্রয়োজন।</>,
      <>আগে থেকে অ্যাকাউন্ট থাকলে <Link href="/login" className="font-semibold text-brand-700 underline">লগ ইন</Link> করুন। পাসওয়ার্ড বা OTP চাইলে শুধু ANAN-এর নিজস্ব পেজে দিন।</>,
      <>অ্যাকাউন্টের তথ্য, ঠিকানা ও অর্ডার দেখতে <Link href="/account" className="font-semibold text-brand-700 underline">আমার অ্যাকাউন্ট</Link> খুলুন।</>,
    ],
  },
  {
    id: "shopping",
    title: "২. পণ্য খোঁজা ও কার্টে যোগ করা",
    steps: [
      <>হোমপেজের সার্চ, ক্যাটাগরি, অফার বা স্টোর পেজ থেকে পণ্য খুঁজুন। পণ্যের বিবরণ, বিক্রেতা, মূল্য এবং উপলভ্য ভ্যারিয়েন্ট দেখে নিন।</>,
      <>পছন্দের পণ্য কার্টে যোগ করুন। পরে কেনার জন্য পণ্য <Link href="/wishlist" className="font-semibold text-brand-700 underline">উইশলিস্টে</Link> রাখতে পারেন।</>,
      <>কার্টে পণ্যের পরিমাণ ও বিবরণ যাচাই করে <Link href="/cart" className="font-semibold text-brand-700 underline">কার্ট</Link> থেকে চেকআউটে যান। একাধিক বিক্রেতার পণ্য একসঙ্গে অর্ডার করা যায়; প্রতিটি বিক্রেতা নিজের অংশটি আলাদাভাবে প্রস্তুত করেন।</>,
    ],
  },
  {
    id: "checkout",
    title: "৩. ঠিকানা, পেমেন্ট ও অর্ডার নিশ্চিত করা",
    steps: [
      <>চেকআউটে নিজের সংরক্ষিত ডেলিভারি ঠিকানা বেছে নিন বা অ্যাকাউন্টে নতুন ঠিকানা যোগ করুন।</>,
      <>অর্ডার নিশ্চিত করার আগে পণ্য, পরিমাণ, প্রযোজ্য ডেলিভারি চার্জ এবং মোট মূল্য দেখে নিন। চেকআউটে যে পেমেন্ট পদ্ধতিগুলো দেখানো হয়, কেবল সেগুলোই ব্যবহার করুন।</>,
      <>অর্ডার জমা দেওয়ার পর নিশ্চিতকরণ পেজে অর্ডারের তথ্য দেখুন। একই অর্ডার আবার জমা না দিয়ে অ্যাকাউন্টের অর্ডার তালিকা থেকে অবস্থা যাচাই করুন।</>,
    ],
  },
  {
    id: "orders",
    title: "৪. অর্ডার দেখা, ডেলিভারি ও রিটার্ন",
    steps: [
      <><Link href="/orders" className="font-semibold text-brand-700 underline">অর্ডারসমূহ</Link> বা অ্যাকাউন্টের “Orders & Returns” অংশে গিয়ে অর্ডার নির্বাচন করুন। একাধিক বিক্রেতা থাকলে তাদের অর্ডার ও আপডেট আলাদাভাবে দেখা যাবে।</>,
      <>ডেলিভারির তথ্য বিক্রেতা বা অপারেশনস আপডেট করলে অর্ডার বিবরণে দেখা যাবে। আপডেট না থাকলে কিছু সময় পরে আবার দেখুন।</>,
      <>ডেলিভারি পাওয়া পণ্যে সমস্যা হলে অর্ডার বিবরণ থেকে রিটার্নের অনুরোধ করুন। আপনার অ্যাকাউন্টে দেখানো রিটার্ন সময়সীমা ও নির্দেশনা অনুসরণ করুন; বিক্রেতা অনুরোধটি পর্যালোচনা করবেন।</>,
      <>রিফান্ড অনুমোদিত হলে পদ্ধতি ও রেফারেন্স অর্ডার/রিটার্ন আপডেটে দেখুন। ANAN পেমেন্ট প্রক্রিয়াকরণের বাইরে কাউকে টাকা পাঠাবেন না।</>,
    ],
  },
  {
    id: "seller",
    title: "৫. বিক্রেতা হিসেবে শুরু",
    steps: [
      <>বিক্রেতা হতে <Link href="/sell" className="font-semibold text-brand-700 underline">বিক্রেতা আবেদন</Link> জমা দিন এবং প্রয়োজনীয় তথ্য পূরণ করুন। আবেদন জমা দিলেই বিক্রেতা অ্যাকাউন্ট বা বিক্রির অনুমতি চালু হয় না।</>,
      <>ANAN-এর অনুমোদনের জন্য অপেক্ষা করুন। অনুমোদিত হলে <Link href="/seller/login" className="font-semibold text-brand-700 underline">বিক্রেতা লগইন</Link> থেকে Seller Centre-এ প্রবেশ করে স্টোরের তথ্য, পণ্য, অর্ডার ও রিটার্ন পরিচালনা করুন।</>,
      <>পণ্য প্রকাশের আগে প্রয়োজনীয় বিবরণ ও ছবি যোগ করুন; পণ্য সবার কাছে দেখানোর আগে ANAN-এর পর্যালোচনা ও অনুমোদন প্রয়োজন হতে পারে।</>,
    ],
  },
  {
    id: "safety",
    title: "৬. নিরাপত্তা ও সহায়তা",
    steps: [
      <>OTP, পাসওয়ার্ড বা অ্যাকাউন্টের গোপন তথ্য কারও সঙ্গে শেয়ার করবেন না। ANAN-এর বাইরে পেমেন্টের অনুরোধ এলে তা এড়িয়ে চলুন।</>,
      <>অর্ডার, রিটার্ন ও গোপনীয়তা বিষয়ে উত্তর পেতে <Link href="/help" className="font-semibold text-brand-700 underline">সহায়তা কেন্দ্র</Link> এবং <Link href="/privacy" className="font-semibold text-brand-700 underline">গোপনীয়তা নীতি</Link> দেখুন।</>,
      <>সহায়তা কেন্দ্রের Contact অংশে বর্তমান যোগাযোগের অবস্থা দেখুন; প্রকাশিত নয় এমন ফোন নম্বর বা ইমেইল ধরে নেবেন না।</>,
    ],
  },
];

export default function UserManualPage() {
  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <section className="border-b border-gray-200 bg-gray-50">
        <div className="container-shell py-10 sm:py-14">
          <nav aria-label="Breadcrumb" className="text-xs text-gray-500">
            <Link href="/" className="hover:text-brand-700">হোম</Link>
            <span className="mx-2" aria-hidden>/</span>
            <Link href="/help" className="hover:text-brand-700">সহায়তা</Link>
            <span className="mx-2" aria-hidden>/</span>
            <span className="text-gray-600">ব্যবহার নির্দেশিকা</span>
          </nav>
          <p className="mt-5 text-xs font-bold uppercase tracking-[.16em] text-brand-700">ANAN ব্যবহার নির্দেশিকা</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">ANAN কীভাবে ব্যবহার করবেন</h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-gray-600">
            কেনাকাটা, অর্ডার পরিচালনা, রিটার্ন এবং বিক্রেতা হিসেবে আবেদন করার ধাপগুলো এখানে দেওয়া হয়েছে।
            পেমেন্ট ও ডেলিভারির উপলভ্যতা চেকআউটে প্রদর্শিত তথ্য অনুযায়ী পরিবর্তিত হতে পারে।
          </p>
          <Link href="/help" className="mt-4 inline-flex text-sm font-bold text-brand-700 underline underline-offset-4">
            সহায়তা কেন্দ্রে যান
          </Link>
        </div>
      </section>

      <div className="container-shell grid gap-8 py-8 sm:py-12 lg:grid-cols-[220px_1fr]">
        <nav aria-label="নির্দেশিকার বিষয়" className="self-start rounded-sm border border-gray-200 p-4 lg:sticky lg:top-28">
          <h2 className="text-sm font-bold text-ink">এই নির্দেশিকায়</h2>
          <ul className="mt-3 space-y-3">
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="text-sm text-gray-600 hover:text-brand-700">
                  {section.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 divide-y divide-gray-200">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-28 py-6 first:pt-0">
              <h2 className="text-xl font-bold text-ink">{section.title}</h2>
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-7 text-gray-600 marker:font-semibold marker:text-brand-700">
                {section.steps.map((step, index) => <li key={`${section.id}-${index}`}>{step}</li>)}
              </ol>
            </section>
          ))}
        </div>
      </div>
      <SiteFooter />
    </main>
  );
}
