import { getTranslations } from "next-intl/server";
import { LanguageToggle } from "@/components/ui/language-toggle";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";
import { LoginForm } from "./login-form";

// Reasons the signout route / guards may pass in ?error= — each maps to an auth.* message.
const NOTICES = { not_configured: "notConfigured", inactive: "inactive", no_institution: "noInstitution" } as const;

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: `Kosh · ${t("submit")}` };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getTranslations("auth");
  const notice = error && error in NOTICES ? t(NOTICES[error as keyof typeof NOTICES]) : undefined;
  return (
    <ToastProvider>
      <main className="auth">
        <div className="auth-tb"><LanguageToggle /><ThemeToggle /></div>
        <div className="cd pad auth-cd">
          <div className="auth-hd">
            <div className="lo" aria-hidden>K</div>
            <h1>{t("loginTitle")}</h1>
            <p>{t("loginSubtitle")}</p>
          </div>
          <LoginForm notice={notice} />
        </div>
      </main>
    </ToastProvider>
  );
}
