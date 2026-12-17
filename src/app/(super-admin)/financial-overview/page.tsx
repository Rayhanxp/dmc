import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { FinancialSummaryView } from "@/components/super-admin/financial-summary-view";
import { loadFinancialSummary } from "@/lib/sa-data";
import { dhakaToday, resolvePeriod } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("financialSummary"))("title")}` };
}

/** Financial summary (6b, read only). Layout + 1 query (financial_summary). */
export default async function FinancialOverview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  const sp = await searchParams;
  const today = dhakaToday();
  const period = resolvePeriod({ p: sp.p, from: sp.from, to: sp.to }, today);
  const [d, locale] = await Promise.all([loadFinancialSummary(await createClient(), period.from, period.to), getLocale()]);
  return <FinancialSummaryView d={d} period={period} today={today} locale={locale as Locale} />;
}
