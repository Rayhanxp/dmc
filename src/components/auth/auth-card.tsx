import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";

/** Centered card used by every signed-out / first-step auth page (login, confirm, set/reset, forgot). */
export function AuthCard({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <ToastProvider>
      <main className="auth">
        <div className="auth-tb"><LanguageToggle /><ThemeToggle /></div>
        <div className="cd pad auth-cd">
          <div className="auth-hd">
            <div className="auth-brand"><div className="lo" aria-hidden>C</div><div><b>{t("appName")}</b><span>{t("appFull")}</span></div></div>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </ToastProvider>
  );
}
