import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/auth-card";
import { currentEmailMode } from "@/lib/auth-link-server";
import { ForgotForm } from "./forgot-form";

export async function generateMetadata() {
  const t = await getTranslations("forgot");
  return { title: `Kosh · ${t("title")}` };
}

// Link mode (no SMTP yet): there is no email to send, so the page says who can help instead of showing a form.
export default async function ForgotPasswordPage() {
  const t = await getTranslations("forgot");
  const smtp = currentEmailMode() === "smtp";
  return (
    <AuthCard title={t("title")} subtitle={smtp ? t("smtpSubtitle") : undefined}>
      {smtp ? <ForgotForm /> : <>
        <p className="auth-p">{t("linkModeBody")}</p>
        <p className="auth-p">{t("linkModeSuperAdmin")}</p>
      </>}
      <p className="auth-alt"><Link href="/login">{t("backToLogin")}</Link></p>
    </AuthCard>
  );
}
