import type { Metadata } from "next";
import { SocialShell } from "@/components/social/social-shell";
import { FeedView } from "@/components/social/feed-view";

export const metadata: Metadata = {
  title: "Social",
  description: "Discover ANAN creators, reels and shoppable stories from verified Bangladeshi sellers.",
  alternates: { canonical: "/social" },
};

export default function SocialHomePage() {
  return (
    <SocialShell>
      <FeedView />
    </SocialShell>
  );
}
