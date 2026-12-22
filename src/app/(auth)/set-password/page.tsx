import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/auth-card";
import { NewPasswordForm } from "@/components/auth/password-form";
import { setInitialPassword } from "@/actions/password";
import { logout } from "@/actions/auth";
import { homeFor, requireSession } from "@/lib/auth";
import { whoLabel } from "@/lib/login-id";

export async function generateMetadata() {
  const t = await getTranslations("password");
  return { title: `CMS · ${t("setTitle")}` };
}

export default async function SetPasswordPage() {
  const me = await requireSession();
  if (me.passwordSetAt) redirect(homeFor(me.role));
  const t = await getTranslations("password");
  return (
    <AuthCard title={t("setTitle")} subtitle={t("setSubtitle", { who: whoLabel(me) })}>
      <NewPasswordForm action={setInitialPassword} submitLabel={t("setSubmit")} />
      <form action={logout} className="auth-alt"><button type="submit" className="lnk">{t("notYou")}</button></form>
    </AuthCard>
  );
}
