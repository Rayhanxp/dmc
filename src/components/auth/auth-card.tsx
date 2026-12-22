import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";
import { loginLogoUrl } from "@/lib/media/login-logo";

/**
 * Centered card used by every signed-out / first-step auth page (login, confirm, set/reset, forgot): soft gradient
 * background, the CMS logo (platform_settings; the "C" mark when none or on any failure), name and subtitle, then the
 * page's title. The logo URL is cached across requests (src/lib/media/login-logo.ts): +0 queries per visit.
 */
export async function AuthCard({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
  const [t, logo] = await Promise.all([getTranslations("common"), loginLogoUrl()]);
  return (
    <ToastProvider>
      <main className="auth">
        <div className="auth-tb"><LanguageToggle /><ThemeToggle /></div>
        <div className="cd auth-cd">
          <div className="auth-hd">
            <div className="auth-brand">
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable */}
              {logo ? <img className="auth-logo" src={logo} alt="" width={52} height={52} /> : <div className="lo" aria-hidden>C</div>}
              <b>{t("appName")}</b><span>{t("appFull")}</span>
            </div>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </ToastProvider>
  );
}
