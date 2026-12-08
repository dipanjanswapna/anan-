import { redirect } from "next/navigation";

/**
 * Creator Studio is gone: every account is a creator, and profile management
 * lives on its own social profile. Old links and bookmarks keep working.
 */
export default function CreatorStudioRedirect() {
  redirect("/social/me");
}
