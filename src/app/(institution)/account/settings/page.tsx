import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadSchoolSettings } from "@/lib/school-data";
import { SchoolSettingsView } from "@/components/school/school-settings-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("school.settings"))("title")}` };
}

// Queries: layout (institution) + 5 here in one parallel wave = 6 (rule 12), plus the cached session.
// Every list is small and capped (fee categories ≤ 200, classes ≤ 300, templates 7); counts and dues come from SQL.
export default async function Page() {
  await requireRole("institution_admin");
  const [data, locale] = await Promise.all([loadSchoolSettings(await createClient()), getLocale()]);
  return <SchoolSettingsView data={data} locale={locale as Locale} />;
}
