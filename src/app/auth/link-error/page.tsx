import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/auth-card";
import { LINK_ERROR_REASONS, type LinkErrorReason } from "@/lib/auth-links";

export async function generateMetadata() {
  const t = await getTranslations("links");
  return { title: `Kosh · ${t("errorTitle")}` };
}

export default async function LinkErrorPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason: raw } = await searchParams;
  const reason: LinkErrorReason = LINK_ERROR_REASONS.includes(raw as LinkErrorReason) ? (raw as LinkErrorReason) : "invalid";
  const t = await getTranslations("links");
  return (
    <AuthCard title={t("errorTitle")}>
      <p role="alert" className="auth-err" style={{ marginBottom: 12 }}>{t(`errors.${reason}`)}</p>
      <p className="auth-p">{reason === "rate_limited" ? t("tryLater") : t("askSuperAdmin")}</p>
      <p className="auth-alt"><Link href="/login">{t("backToLogin")}</Link></p>
    </AuthCard>
  );
}
