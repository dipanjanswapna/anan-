import type { Metadata } from "next";
import { AdminChatModeration } from "@/components/chat/admin-chat-moderation";

export const metadata: Metadata = {
  title: "Chat moderation — ANAN Admin",
  description: "Review reported marketplace conversations under audit-logged access.",
  robots: { index: false, follow: false },
};

export default function AdminChatPage() {
  return <AdminChatModeration />;
}
