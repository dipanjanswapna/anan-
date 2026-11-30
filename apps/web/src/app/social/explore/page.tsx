import type { Metadata } from "next";
import { SocialShell } from "@/components/social/social-shell";
import { ExploreView } from "@/components/social/explore-view";

export const metadata: Metadata = {
  title: "Explore creators",
  description: "Trending ANAN creator posts ranked by real engagement from the last 30 days.",
  alternates: { canonical: "/social/explore" },
};

export default function ExplorePage() {
  return (
    <SocialShell>
      <ExploreView />
    </SocialShell>
  );
}
