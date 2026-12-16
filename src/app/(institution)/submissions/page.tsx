import { randomUUID } from "node:crypto";
import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadFinanceSummary } from "@/lib/finance-data";
import { loadMySubmissions, readSubmissionParams } from "@/lib/submissions-data";
import { dhakaMonth } from "@/lib/reports";
import { dhakaToday } from "@/lib/period";
import { SubmitView } from "@/components/submissions/submit-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Kosh · ${(await getTranslations("submissions"))("title")}` };
}

// Payment to the owner (5.4). Queries: layout + 2 in parallel = 3 (rule 12): the balance line and the cap
// (finance_summary), one page of the history with its count.
export default async function Submissions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("institution_admin");
  const p = readSubmissionParams(await searchParams);
  const sb = await createClient();
  const [summary, history, locale] = await Promise.all([
    loadFinanceSummary(sb, me.institutionId!, dhakaMonth()), loadMySubmissions(sb, me.institutionId!, p), getLocale(),
  ]);
  return <SubmitView s={summary} rows={history.rows} total={history.total} p={p} locale={locale as Locale} today={dhakaToday()} requestId={randomUUID()} />;
}
