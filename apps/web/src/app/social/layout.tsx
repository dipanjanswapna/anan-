import type { Metadata } from "next";
import { SocialThemeProvider } from "@/components/social/social-theme";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function SocialLayout({ children }: { children: React.ReactNode }) {
  // Read the logged-in user's theme from the session-style token cookie best
  // effort: the provider will refetch from /api/social/preferences once hydrated.
  const initialTheme = "system";

  return (
    <SocialThemeProvider initialTheme={initialTheme} userId={null}>
      {children}
      {/* Anti-flash: apply the resolved theme attribute before React hydrates. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){var k='anan-social-theme';var saved=null;try{saved=localStorage.getItem(k)}catch(e){}var theme=saved==='dark'||saved==='light'||saved==='system'?saved:'system';var dark=theme==='dark'||(theme==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);try{var d=document.documentElement;d.setAttribute('data-social-theme',dark?'dark':'light');d.style.colorScheme=dark?'dark':'light';if(dark){document.body&&document.body.classList.add('social-dark-body')}}catch(e){}})();`,
        }}
      />
    </SocialThemeProvider>
  );
}
