import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "./login-form";

// Reasons the signout route / guards may pass in ?error= — each maps to an auth.* message.
const NOTICES = { not_configured: "notConfigured", inactive: "inactive", no_institution: "noInstitution" } as const;

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: `CMS · ${t("submit")}` };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getTranslations("auth");
  const notice = error && error in NOTICES ? t(NOTICES[error as keyof typeof NOTICES]) : undefined;
  const noticeSetup = error === "not_configured";
  return (
    <AuthCard title={t("loginTitle")} subtitle={t("loginSubtitle")}>
      <LoginForm notice={notice} noticeSetup={noticeSetup} />
      <p className="auth-alt quiet"><Link href="/forgot-password">{t("forgotLink")}</Link></p>
    </AuthCard>
  );
}
