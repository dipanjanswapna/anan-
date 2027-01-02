import { AdminAnalytics } from "@/components/admin-analytics";
import { AdminAnalyticsPanel } from "@/components/panel/admin-ops";

export const metadata = { title: "Performance & analytics — ANAN Admin", robots: { index: false, follow: false } };

export default function AdminAnalyticsPage() {
  return (<div className="compact-page grid gap-4"><AdminAnalyticsPanel /><AdminAnalytics /></div>);
}
