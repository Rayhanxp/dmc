import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { toCsv, toXlsx } from "@/lib/export";
import { loadRemPage, parsePaymentsQuery, type RemRow } from "@/lib/remittance-data";
import { formatDateTime, formatMonth, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { Column, ReportResult } from "@/lib/reports";

export const runtime = "nodejs";

// Performance budget B10: read in batches of 1,000 (the SQL cap), at most 20,000 rows per file.
const BATCH = 1000;
const MAX_ROWS = 20_000;

/** Payment submissions (current tab + filters) as Excel or CSV. Super Admin only; RLS applies to every query. */
export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  if (me.role !== "super_admin" || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const format = sp.format === "csv" ? "csv" : "xlsx";
  const query = parsePaymentsQuery(sp);

  const [locale, t, tp] = await Promise.all([getLocale() as Promise<Locale>, getTranslations("payments.export"), getTranslations("payments")]);
  const sb = await createClient();
  const rows: RemRow[] = [];
  let total = 0;
  try {
    for (let page = 1; rows.length < MAX_ROWS; page++) {
      const r = await loadRemPage(sb, query, BATCH, page);
      total = r.total;
      rows.push(...r.rows);
      if (r.rows.length < BATCH || rows.length >= total) break;
    }
  } catch (e) { console.error("payments export failed:", e); return new NextResponse("Export failed", { status: 500 }); }

  const columns: Column[] = [
    { key: "ps", label: t("colPs"), type: "text" }, { key: "inst", label: t("colInstitution"), type: "text" },
    { key: "code", label: t("colCode"), type: "text" }, { key: "period", label: t("colPeriod"), type: "text" },
    { key: "method", label: t("colMethod"), type: "text" }, { key: "ref", label: t("colReference"), type: "text" },
    { key: "paid", label: t("colPaidOn"), type: "text" }, { key: "sent", label: t("colSubmitted"), type: "text" },
    { key: "status", label: t("colStatus"), type: "text" }, { key: "reviewed", label: t("colReviewed"), type: "text" },
    { key: "note", label: t("colReviewNote"), type: "text" }, { key: "amount", label: t("colAmount"), type: "money" },
  ];
  const result: ReportResult = {
    title: t("title"), columns,
    rows: rows.slice(0, MAX_ROWS).map((r) => ({
      ps: r.psNo, inst: institutionName(r.institution, locale), code: r.institution.code,
      period: r.period ? formatMonth(r.period.slice(0, 7), locale) : "", method: r.method ? tp(`method.${r.method}`) : "",
      ref: r.reference ?? "", paid: r.paidOn ?? "", sent: formatDateTime(r.submittedAt, locale), status: tp(`status.${r.status}`),
      reviewed: r.reviewedAt ? formatDateTime(r.reviewedAt, locale) : "", note: r.reviewNote ?? "", amount: r.amount,
    })),
  };
  if (total > MAX_ROWS) result.rows.push({ ps: t("truncated", { n: String(MAX_ROWS) }) });
  const name = `kosh-payment-submissions-${query.tab}`;
  const common = { "Cache-Control": "private, no-store" };
  if (format === "xlsx") {
    return new NextResponse(new Uint8Array(await toXlsx(result)), { headers: { ...common,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"` } });
  }
  return new NextResponse(toCsv(result), { headers: { ...common, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
