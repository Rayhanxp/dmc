import "server-only";
import { getLocale } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { createClient } from "@/lib/supabase/server";
import { dhakaMonth, loadReport, readParams, type ReportData } from "@/lib/reports";
import type { ReportsViewProps } from "./reports-view";

/** Everything the Reports view needs, in one parallel wave (≤ 3 queries + auth; performance rule B4). */
export async function loadReportsPage(raw: Record<string, string | undefined>, basePath: string, isSuper: boolean): Promise<ReportsViewProps> {
  const p = readParams(raw, isSuper);
  const sb = await createClient(); // RLS: an Institution Admin only ever reads their own rows
  const [locale, insts, data] = await Promise.all([
    getLocale(),
    isSuper ? sb.from("institutions").select("id, name, name_bn").order("code") : Promise.resolve({ data: [], error: null }),
    loadReport(sb, p).catch((e: unknown): ReportData | null => { console.error("report failed:", p.report, e instanceof Error ? e.message : e); return null; }),
  ]);
  const year = +dhakaMonth(0).slice(0, 4);
  return { basePath, isSuper, p, data, failed: data === null, institutions: insts.data ?? [], locale: locale as Locale, minYear: year - 9, maxYear: year };
}
