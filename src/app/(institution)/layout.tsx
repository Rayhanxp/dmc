import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { institutionName } from "@/i18n/format";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const [{ data: inst }, tNav, t, locale] = await Promise.all([
    supabase.from("institutions").select("name, name_bn, code").eq("id", me.institutionId!).single(),
    getTranslations("nav"),
    getTranslations("shell"),
    getLocale(),
  ]);
  return (
    <InstitutionShell {...institutionNav(tNav)}
      institution={{ name: inst ? institutionName(inst, locale) : t("institutionFallback"), code: inst?.code ?? "" }}
      user={{ name: me.fullName, role: t("roleInstitutionAdmin"), email: me.email }}>
      {children}
    </InstitutionShell>
  );
}
