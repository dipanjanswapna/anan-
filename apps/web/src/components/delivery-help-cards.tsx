/** In-panel Bangla help: fee chain + system flow + money rule. */
export function DeliveryHelpCards() {
  const cards = [
    { title: "ডেলিভারি ফি কীভাবে হিসাব হয়", body: "Admin rate (zone + ওজন) → ফ্রি ডেলিভারি অফার থাকলে সেই অংশ সেলার বহন করেন → কাস্টমার বাকিটা দেন। কুরিয়ারের আসল খরচ কম হলে বাড়তি টাকা সেলার পান, বেশি হলে ঘাটতি সেলারের হিসাব থেকে কাটে। ANAN শুধু commission নেয়।" },
    { title: "টাকা কখন পাবেন", body: "পণ্য পৌঁছানো নিশ্চিত হলে (PIN / কাস্টমার 'পণ্য পেয়েছি' / auto-confirm) payable তৈরি হয়। বিরোধ থাকলে টাকা ও পয়েন্ট আটকে থাকে। COD টাকা কুরিয়ার জমা দিলে মিলিয়ে তারপর ছাড়া হয়।" },
    { title: "ANAN Delivery বনাম My Courier Partners", body: "ANAN Delivery = Admin-এর কুরিয়ার অ্যাকাউন্ট দিয়ে পাঠানো। My Courier Partners = আপনার নিজের কুরিয়ার অ্যাকাউন্ট। Admin বন্ধ করে দিলে নিজের integration লুকিয়ে যাবে এবং শুধু ANAN Delivery চলবে।" },
    { title: "কুপন ও পয়েন্টের খরচ", body: "নিজের কুপন, Admin-এর কুপন আর loyalty পয়েন্ট (100 পয়েন্ট = ৳1) — সব ছাড়ের খরচ সেলার বহন করেন। Commission কাটা হয় ছাড়ের পরের পণ্যের দামের ওপর।" },
  ];
  return (
    <section aria-label="ডেলিভারি সাহায্য" className="grid gap-3 sm:grid-cols-2">
      {cards.map((c) => (
        <article key={c.title} className="rounded-xl border border-[#EAEAEC] bg-[#FAFAFB] p-4">
          <h3 className="text-sm font-extrabold text-[#282C3F]">{c.title}</h3>
          <p className="mt-1 text-xs leading-5 text-[#535766]">{c.body}</p>
        </article>
      ))}
    </section>
  );
}
