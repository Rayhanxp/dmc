import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { OverviewView } from "@/components/overview/overview-view";
import { loadCollectionsTotal, loadInstitutionRows, loadPending, loadYearMonths } from "@/lib/institution-data";
import { dhakaToday, resolvePeriod } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = dhakaToday();
  const period = resolvePeriod({ p: sp.p, from: sp.from, to: sp.to }, today);
  const locale = (await getLocale()) as Locale;
  const sb = await createClient();
  const [rows, prevCollections, pending, months] = await Promise.all([
    loadInstitutionRows(sb, period.from, period.to),
    loadCollectionsTotal(sb, period.prevFrom, period.prevTo),
    loadPending(sb),
    loadYearMonths(sb, period.year),
  ]);
  return <OverviewView period={period} today={today} locale={locale} rows={rows} prevCollections={prevCollections} pending={pending} months={months} />;
}
