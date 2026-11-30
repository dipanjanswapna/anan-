import type { Metadata } from "next";
import { SocialShell } from "@/components/social/social-shell";
import { ReelsView } from "@/components/social/reels-view";

export const metadata: Metadata = {
  title: "Reels",
  description: "Short vertical videos from ANAN creators — swipe through real product discoveries.",
  alternates: { canonical: "/social/reels" },
};

export default function ReelsPage() {
  return (
    <SocialShell flush>
      <ReelsView />
    </SocialShell>
  );
}
