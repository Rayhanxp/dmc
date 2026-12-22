import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadSchoolSettings } from "@/lib/school-data";
import { SchoolSettingsView } from "@/components/school/school-settings-view";
import type { Locale } from "@/i18n/config";
import { institutionName } from "@/i18n/format";
import { institutionShell, shellMedia } from "@/lib/media/shell";
import { contactEmail } from "@/lib/login-id";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("school.settings"))("title")}` };
}

// Queries: layout (institution) + 4 here in one parallel wave = 5 (rule 12), plus the cached session. (6c: fee categories
// moved to /fees, so fee_type_summary is no longer read here.)
// Logo + profile picture + the read-only institution info (6d) reuse the layout's institution row and signed URLs
// (React cache): 0 extra queries.
// Every list is small and capped (fee categories ≤ 200, classes ≤ 300, templates 7); counts and dues come from SQL.
export default async function Page() {
  const me = await requireRole("institution_admin");
  const [data, locale, inst] = await Promise.all([loadSchoolSettings(await createClient()), getLocale(), institutionShell(me.institutionId!)]);
  const pics = await shellMedia(inst?.logo_path ?? null, me.avatarThumbPath);
  return <SchoolSettingsView data={data} locale={locale as Locale}
    media={{ instName: inst ? institutionName(inst, locale as Locale) : "", logo: pics.logo, userName: me.fullName, avatar: pics.avatar }}
    me={{ name: me.fullName, email: contactEmail(me.email), loginId: me.loginId }} info={inst} />;
}
