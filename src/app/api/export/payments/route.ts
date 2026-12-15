import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { loadSubmissionsForExport, parseSubmissionsQuery } from "@/lib/remittance-data";
import { toCsv, toXlsx } from "@/lib/export";
import { dhakaToday } from "@/lib/period";
import { formatDate, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { Column, ReportResult } from "@/lib/reports";

export const runtime = "nodejs";
const MAX_ROWS = 5000;

/** Payment submissions with the list's filters, as Excel or CSV. Super Admin only; RLS applies. */
export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  if (me.role !== "super_admin" || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const format = sp.format === "csv" ? "csv" : "xlsx";
  const q = parseSubmissionsQuery(sp);

  const locale = (await getLocale()) as Locale;
  const [t, tp] = await Promise.all([getTranslations("payments.export"), getTranslations("payments")]);
  let data;
  try { data = await loadSubmissionsForExport(await createClient(), q, MAX_ROWS); }
  catch (e) { console.error("payments export failed:", e); return new NextResponse("Export failed", { status: 500 }); }

  const columns: Column[] = [
    { key: "id", label: t("colId"), type: "text" }, { key: "inst", label: t("colInstitution"), type: "text" },
    { key: "code", label: t("colCode"), type: "text" }, { key: "period", label: t("colPeriod"), type: "text" },
    { key: "method", label: t("colMethod"), type: "text" }, { key: "paid", label: t("colPaidOn"), type: "text" },
    { key: "ref", label: t("colReference"), type: "text" }, { key: "amount", label: t("colAmount"), type: "money" },
    { key: "sent", label: t("colSent"), type: "text" }, { key: "status", label: t("colStatus"), type: "text" },
    { key: "reviewed", label: t("colReviewed"), type: "text" }, { key: "rnote", label: t("colReviewNote"), type: "text" },
  ];
  const result: ReportResult = {
    title: t("title"), columns,
    note: data.truncated ? t("truncated", { max: String(MAX_ROWS) }) : undefined,
    rows: data.rows.map((r) => ({
      id: r.psNo ?? "", inst: institutionName({ name: r.instName, name_bn: r.instNameBn }, locale), code: r.instCode,
      period: r.period ? r.period.slice(0, 7) : "", method: r.method ? tp(`method.${r.method}`) : "", paid: r.paidOn ?? "",
      ref: r.reference ?? "", amount: r.amount, sent: formatDate(r.submittedAt, locale), status: tp(`status.${r.status}`),
      reviewed: r.reviewedAt ? formatDate(r.reviewedAt, locale) : "", rnote: r.reviewNote ?? "",
    })),
  };
  const name = `kosh-payment-submissions-${q.tab}-${dhakaToday()}`;
  const common = { "Cache-Control": "private, no-store" };
  if (format === "xlsx") {
    return new NextResponse(new Uint8Array(await toXlsx(result)), { headers: { ...common,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"` } });
  }
  return new NextResponse(toCsv(result), { headers: { ...common, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
