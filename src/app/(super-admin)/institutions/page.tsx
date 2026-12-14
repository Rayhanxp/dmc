import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { InstitutionsView, parseInstitutionsQuery } from "@/components/institutions/institutions-view";
import { loadAdminNames, loadInstitutionRows } from "@/lib/institution-data";
import { dhakaToday } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

// Collections = this calendar year (Asia/Dhaka, 1 Jan → today). Dues = all unpaid fees as of today.
export default async function Institutions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = dhakaToday();
  const year = +today.slice(0, 4);
  const sb = await createClient();
  const [rows, admins, locale] = await Promise.all([loadInstitutionRows(sb, `${year}-01-01`, today), loadAdminNames(sb), getLocale()]);
  return <InstitutionsView rows={rows} admins={admins} locale={locale as Locale} year={year} query={parseInstitutionsQuery(sp)} showAdd={sp.add === "1"} />;
}
