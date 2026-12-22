import Link from "next/link";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/auth-card";
import { NewPasswordForm } from "@/components/auth/password-form";
import { resetPassword } from "@/actions/password";
import { requireSession } from "@/lib/auth";
import { RECOVERY_COOKIE } from "@/lib/auth-links";
import { whoLabel } from "@/lib/login-id";

export async function generateMetadata() {
  const t = await getTranslations("password");
  return { title: `CMS · ${t("resetTitle")}` };
}

// Only right after a verified recovery link (cookie bound to this user, 30 minutes) — not for any signed-in session.
export default async function ResetPasswordPage() {
  const me = await requireSession();
  const t = await getTranslations("password");
  const ok = (await cookies()).get(RECOVERY_COOKIE)?.value === me.id;
  if (!ok) {
    return (
      <AuthCard title={t("resetTitle")}>
        <p role="alert" className="auth-err" style={{ marginBottom: 12 }}>{t("recoveryExpired")}</p>
        <p className="auth-alt"><Link href="/login">{t("backHome")}</Link></p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("resetTitle")} subtitle={t("resetSubtitle", { who: whoLabel(me) })}>
      <NewPasswordForm action={resetPassword} submitLabel={t("resetSubmit")} />
    </AuthCard>
  );
}
