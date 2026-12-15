import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { PaymentsView } from "@/components/payments/payments-view";
import { loadInstitutionOptions, loadRemById, loadRemPage, loadRemSummary, loadReviewContext, parsePaymentsQuery } from "@/lib/remittance-data";
import { dhakaToday } from "@/lib/period";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("payments"))("title")}` };
}

// One page of submissions (25), KPIs and tab counts from SQL (migration 015). At most 6 queries, in two parallel rounds.
export default async function Payments({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = parsePaymentsQuery(await searchParams);
  const sb = await createClient();
  const [summary, page, institutions, locale] = await Promise.all([
    loadRemSummary(sb, query), loadRemPage(sb, query), loadInstitutionOptions(sb), getLocale(),
  ]);
  // Review panel: the submission in ?id=, else the first row of the pending queue.
  const selectedId = query.id ?? (query.tab === "pending" ? page.rows[0]?.id : undefined) ?? null;
  const [selected, context] = selectedId
    ? await Promise.all([page.rows.find((r) => r.id === selectedId) ?? loadRemById(sb, selectedId), loadReviewContext(sb, selectedId)])
    : [null, null];
  return <PaymentsView locale={locale as Locale} query={query} today={dhakaToday()} summary={summary} rows={page.rows} total={page.total}
    selected={selected} context={context} institutions={institutions} />;
}
