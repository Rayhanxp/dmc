import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadSettlementPage } from "@/lib/settlement-data";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { InstitutionSettlementView } from "@/components/settlement/settlement-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("settlement"))("title")}` };
}

/** The institution's own settlement statement (6f, read only). Layout + 2 queries in parallel (settlement_statement,
 *  remittance_history) = 3 (rule 12). RLS and the function's own check keep it to this institution. */
export default async function Settlement({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("institution_admin");
  const sp = await searchParams;
  const [d, locale] = await Promise.all([loadSettlementPage(await createClient(), me.institutionId!, sp, dhakaMonth(), addMonths), getLocale()]);
  return <InstitutionSettlementView d={d} locale={locale as Locale} />;
}
