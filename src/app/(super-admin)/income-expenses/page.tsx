import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SaFinanceView } from "@/components/super-admin/sa-finance-view";
import { loadSaFinance } from "@/lib/sa-data";
import { readSaFinanceParams, recentMonths } from "@/lib/sa-params";
import { dhakaToday } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("saFinance"))("title")}` };
}

/** Income & expenses of every institution (6b, read only). Layout + 3 queries (+ 1 when an institution is chosen). */
export default async function IncomeExpenses({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  const today = dhakaToday();
  const p = readSaFinanceParams(await searchParams, today);
  const [d, locale] = await Promise.all([loadSaFinance(await createClient(), p), getLocale()]);
  return <SaFinanceView d={d} p={p} today={today} months={recentMonths(today)} locale={locale as Locale} />;
}
