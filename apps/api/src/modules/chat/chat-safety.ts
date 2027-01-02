/** Chat safety: warn (never silently block) on phone/external-payment sharing. */
export function chatSafetyWarning(body: string): { code: string; messageBn: string; messageEn: string } | null {
  const text = body ?? "";
  const phone = /(?:\+?880|0)1[3-9][\s-]?\d{4}[\s-]?\d{4}/.test(text.replace(/[^\d+]/g, " ").replace(/\s+/g, " ")) || /(?:\+?880|0)1[3-9]\d{8}/.test(text.replace(/[\s-]/g, ""));
  const externalPay = /(bkash|nagad|rocket|upay|বিকাশ|নগদ|রকেট).{0,30}(send|pay|number|পাঠান|দিন|নম্বর)/i.test(text)
    || /(whatsapp|imo|telegram|হোয়াটসঅ্যাপ)/i.test(text);
  if (externalPay) return { code: "EXTERNAL_PAYMENT",
    messageBn: "সাবধান: ANAN-এর বাইরে টাকা পাঠালে ANAN দায় নেবে না। অর্ডারের ভেতরেই পেমেন্ট করুন।",
    messageEn: "Warning: paying outside ANAN is not protected. Pay inside your order." };
  if (phone) return { code: "PHONE_SHARING",
    messageBn: "সাবধান: ব্যক্তিগত নম্বর শেয়ার করলে প্রতারণার ঝুঁকি থাকে। ANAN চ্যাটেই কথা বলুন।",
    messageEn: "Warning: sharing personal numbers risks fraud. Keep chatting in ANAN." };
  return null;
}
