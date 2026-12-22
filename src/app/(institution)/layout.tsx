import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { institutionName } from "@/i18n/format";
import { institutionShell, shellMedia } from "@/lib/media/shell";
import { whoLabel } from "@/lib/login-id";

// Queries: the cached session, the institution row, then + 1 Storage call signing the logo and the own avatar
// thumbnail and the CMS logo (only when any exists; the CMS logo path is cached across requests, +0 queries). Both are
// React-cached, so a page asking again costs nothing.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("institution_admin");
  const [inst, tNav, t, locale] = await Promise.all([
    institutionShell(me.institutionId!),
    getTranslations("nav"),
    getTranslations("shell"),
    getLocale(),
  ]);
  const pics = await shellMedia(inst?.logo_path ?? null, me.avatarThumbPath);
  return (
    <InstitutionShell {...institutionNav(tNav)}
      institution={{ name: inst ? institutionName(inst, locale) : t("institutionFallback"), code: inst?.code ?? "", logo: pics.logo }}
      user={{ name: me.fullName, role: t("roleInstitutionAdmin"), email: whoLabel(me), avatar: pics.avatar }} cmsLogo={pics.platform}>
      {children}
    </InstitutionShell>
  );
}
