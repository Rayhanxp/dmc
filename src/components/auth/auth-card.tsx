import type { ReactNode } from "react";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";

/** Centered card used by every signed-out / first-step auth page (login, confirm, set/reset, forgot). */
export function AuthCard({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <ToastProvider>
      <main className="auth">
        <div className="auth-tb"><LanguageToggle /><ThemeToggle /></div>
        <div className="cd pad auth-cd">
          <div className="auth-hd">
            <div className="lo" aria-hidden>K</div>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </ToastProvider>
  );
}
