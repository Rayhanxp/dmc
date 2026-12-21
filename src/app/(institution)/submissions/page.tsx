import { randomUUID } from "node:crypto";
import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadFinanceSummary } from "@/lib/finance-data";
import { loadMySubmissions, readSubmissionParams } from "@/lib/submissions-data";
import { addMonths, dhakaMonth } from "@/lib/reports";
import { TAG_MONTHS, loadTagRoom } from "@/lib/settlement-data";
import { dhakaToday } from "@/lib/period";
import { SubmitView } from "@/components/submissions/submit-view";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `CMS · ${(await getTranslations("submissions"))("title")}` };
}

// Payment to the owner (5.4). Queries: layout + 3 in parallel = 4 (rule 12): the balance line and the cap
// (finance_summary), one page of the history with its count, and (6f) what is still unsent per month for the
// "which month's income" picker (settlement_statement, last 24 months).
export default async function Submissions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole("institution_admin");
  const p = readSubmissionParams(await searchParams);
  const sb = await createClient();
  const now = dhakaMonth();
  const [summary, history, room, locale] = await Promise.all([
    loadFinanceSummary(sb, me.institutionId!, now), loadMySubmissions(sb, me.institutionId!, p),
    loadTagRoom(sb, me.institutionId!, addMonths(now, -(TAG_MONTHS - 1)), now), getLocale(),
  ]);
  return <SubmitView s={summary} rows={history.rows} total={history.total} p={p} locale={locale as Locale} today={dhakaToday()}
    requestId={randomUUID()} room={room} />;
}
