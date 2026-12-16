import { randomUUID } from "node:crypto";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { PaymentsView } from "@/components/payments/payments-view";
import { loadInstitutionOptions, loadRemittanceOverview, loadReviewInfo, loadSubmission, loadSubmissions, parseSubmissionsQuery } from "@/lib/remittance-data";
import { dhakaToday } from "@/lib/period";
import { dhakaMonth } from "@/lib/reports";
import { loadFinanceSummary } from "@/lib/finance-data";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

// Queries: overview + one list page + institutions in parallel, then the selected submission's facts and its institution's
// money summary (finance_summary, 5.4) in parallel: 5 (rule B4).
export default async function Payments({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = parseSubmissionsQuery(await searchParams);
  const sb = await createClient();
  const [overview, list, institutions, locale] = await Promise.all([
    loadRemittanceOverview(sb, query.inst), loadSubmissions(sb, query), loadInstitutionOptions(sb), getLocale(),
  ]);
  // Selected: the one in ?id= (may be on another page or tab), else the first row of this page.
  const selected = query.id ? (list.rows.find((r) => r.id === query.id) ?? await loadSubmission(sb, query.id)) : (list.rows[0] ?? null);
  const [info, money] = selected
    ? await Promise.all([loadReviewInfo(sb, selected.id), loadFinanceSummary(sb, selected.institutionId, dhakaMonth())])
    : [null, null];
  return <PaymentsView query={query} locale={locale as Locale} today={dhakaToday()} overview={overview} rows={list.rows} total={list.total}
    institutions={institutions} selected={selected} info={info} money={money} requestId={randomUUID()} />;
}
