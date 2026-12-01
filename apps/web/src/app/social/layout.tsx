import { SocialThemeProvider } from "@/components/social/social-theme";

export const dynamic = "force-dynamic";
export const dynamicParams = false;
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
          __html: `(function(){var k='anan-social-theme';var saved=null;try{saved=localStorage.getItem(k)}catch(e){}var t=saved==='dark'||saved==='light'?saved:'system';var d=document.documentElement;if(t==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches){t='dark'}d.setAttribute('data-social-theme-root',t);try{if(t==='dark'){document.documentElement.classList.add('darkRoot')}else{document.documentElement.classList.remove('darkRoot')}}catch(e){}})();`,
        }}
      />
    </SocialThemeProvider>
  );
}
