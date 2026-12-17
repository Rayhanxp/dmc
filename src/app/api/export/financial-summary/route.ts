import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { csvStream } from "@/lib/csv-stream";
import { loadFinancialSummary } from "@/lib/sa-data";
import { dhakaToday, resolvePeriod } from "@/lib/period";
import { institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const runtime = "nodejs";

// Financial summary → CSV (6b): one row per institution and the total row, from the same SQL call as the page
// (financial_summary). Super Admin only. No owner's net (decision 6b). The period is read like the page's (?p, from, to).
export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  if (me.role !== "super_admin" || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const period = resolvePeriod({ p: sp.p, from: sp.from, to: sp.to }, dhakaToday());
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("financialSummary.csv");
  const ti = await getTranslations("financialSummary");
  let d;
  try { d = await loadFinancialSummary(await createClient(), period.from, period.to); }
  catch (e) { console.error("financial summary export failed:", e); return new NextResponse("Export failed", { status: 500 }); }
  const head = ["institution", "code", "collections", "expenses", "hqExpenses", "received", "cash", "dues"].map((k) => t(`col.${k}` as "col.code"));
  const lines = [
    ...d.rows.map((r) => [institutionName(r, locale), r.code, r.collections, r.expenses, r.hqExpenses, r.received, r.cash, r.dues]),
    [ti("total"), "", d.total.collections, d.total.expenses, d.total.hqExpenses, d.total.received, d.total.cash, d.total.dues],
    [t("periodNote", { from: period.from, to: period.to })],
  ];
  return csvStream(`financial-summary-${period.from}_${period.to}.csv`, head, async (offset) => (offset ? [] : lines),
    { page: lines.length + 1, max: lines.length + 1, truncated: "" });
}
