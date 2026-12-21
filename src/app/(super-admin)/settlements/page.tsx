import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadSettlementMonth, readMonth } from "@/lib/settlement-data";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { SettlementMonthView } from "@/components/settlement/settlement-month-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("settlement.month"))("title")}` };
}

/** All institutions, one month (6f, read only). Layout + 1 query (settlement_month). */
export default async function Settlements({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("super_admin");
  const sp = await searchParams;
  const now = dhakaMonth();
  const month = readMonth(sp.month, now);
  const [d, locale] = await Promise.all([loadSettlementMonth(await createClient(), month), getLocale()]);
  const months = Array.from({ length: 24 }, (_, i) => addMonths(now, -i));
  return <SettlementMonthView d={d} months={months} locale={locale as Locale} />;
}
