import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dhakaToday } from "@/lib/period";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { loadFees, readFeesParams } from "@/lib/fees-data";
import { FeesView } from "@/components/fees/fees-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("feeMgmt"))("title")}` };
}

// Fee management (6c). Queries: layout (institution) + 3 in one parallel wave (fee categories, open classes with default
// fees, fee_overview) + 1 for the tab (templates on "Fee categories", one page of recent charges on "One-time charge")
// = layout + ≤ 4 (rule 12). Every change goes through the existing audited functions (src/actions/classes.ts).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("institution_admin");
  const p = readFeesParams(await searchParams);
  const [data, locale] = await Promise.all([loadFees(await createClient(), p), getLocale()]);
  const m = dhakaMonth();
  return <FeesView data={data} p={p} locale={locale as Locale} months={{ this: `${m}-01`, next: `${addMonths(m, 1)}-01`, today: dhakaToday() }} />;
}
