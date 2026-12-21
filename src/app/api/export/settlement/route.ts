import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { loadHistoryForExport, loadSettlementMonth, loadStatement, readHistoryParams, readMonth, readYear, yearRange } from "@/lib/settlement-data";
import { toCsv, toXlsx } from "@/lib/export";
import { dhakaMonth, type Column, type ReportResult } from "@/lib/reports";
import { dhakaToday } from "@/lib/period";
import { formatDate, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";

export const runtime = "nodejs";
const MAX_ROWS = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Settlement (6f) as CSV/Excel. kind=statement|history: the Institution Admin always gets its own institution (the
 *  `inst` parameter is ignored); the Super Admin names one (history may be all). kind=month: Super Admin only.
 *  Read only; the SQL functions and RLS check access again. */
export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  const sa = me.role === "super_admin";
  if (!me.passwordSetAt || (!sa && (me.role !== "institution_admin" || !me.institutionId))) return new NextResponse("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const format = sp.format === "csv" ? "csv" : "xlsx";
  const kind = sp.kind;
  if (kind !== "statement" && kind !== "history" && kind !== "month") return new NextResponse("Bad request", { status: 400 });
  if (kind === "month" && !sa) return new NextResponse("Forbidden", { status: 403 });
  const inst = sa ? (sp.inst && UUID.test(sp.inst) ? sp.inst : null) : me.institutionId!;
  if (kind === "statement" && !inst) return new NextResponse("Bad request", { status: 400 });

  const locale = (await getLocale()) as Locale;
  const [t, tp] = await Promise.all([getTranslations("settlement.csv"), getTranslations("payments")]);
  const now = dhakaMonth();
  const sb = await createClient();
  let result: ReportResult;
  let name: string;
  try {
    if (kind === "statement") {
      const year = readYear(sp.year, now);
      const { from, to } = yearRange(year, now);
      const st = await loadStatement(sb, inst!, from, to);
      const columns: Column[] = [
        { key: "month", label: t("colMonth"), type: "text" }, { key: "opening", label: t("colOpening"), type: "money" },
        { key: "collections", label: t("colCollections"), type: "money" }, { key: "other", label: t("colOtherIncome"), type: "money" },
        { key: "income", label: t("colIncome"), type: "money" }, { key: "expenses", label: t("colExpenses"), type: "money" },
        { key: "net", label: t("colNet"), type: "money" }, { key: "sent", label: t("colSent"), type: "money" },
        { key: "closing", label: t("colClosing"), type: "money" }, { key: "tagged", label: t("colTagged"), type: "money" },
        { key: "remaining", label: t("colRemaining"), type: "money" }, { key: "pending", label: t("colPendingTagged"), type: "money" },
        { key: "corrected", label: t("colCorrected"), type: "text" },
      ];
      result = {
        title: t("statementTitle", { year: String(year) }), columns, note: t("statementNote"),
        rows: st.months.map((m) => ({
          month: m.month.slice(0, 7), opening: m.opening, collections: m.collections, other: m.otherIncome, income: m.income,
          expenses: m.expenses, net: m.net, sent: m.sent, closing: m.closing, tagged: m.tagged, remaining: m.remaining,
          pending: m.pendingTagged, corrected: m.voids + m.reversals + m.laterTagged > 0 ? t("yes") : "",
        })),
      };
      name = `cms-settlement-${year}`;
    } else if (kind === "month") {
      const month = readMonth(sp.month, now);
      const d = await loadSettlementMonth(sb, month);
      const columns: Column[] = [
        { key: "inst", label: t("colInstitution"), type: "text" }, { key: "code", label: t("colCode"), type: "text" },
        { key: "opening", label: t("colOpening"), type: "money" }, { key: "income", label: t("colIncome"), type: "money" },
        { key: "expenses", label: t("colExpenses"), type: "money" }, { key: "sent", label: t("colSent"), type: "money" },
        { key: "closing", label: t("colClosing"), type: "money" }, { key: "tagged", label: t("colTagged"), type: "money" },
        { key: "remaining", label: t("colRemaining"), type: "money" }, { key: "pending", label: t("colPending"), type: "money" },
      ];
      result = {
        title: t("monthTitle", { month }), columns, note: t("monthNote"),
        rows: d.rows.map((r) => ({
          inst: institutionName({ name: r.name, name_bn: r.nameBn }, locale), code: r.code, opening: r.opening, income: r.income,
          expenses: r.expenses, sent: r.sent, closing: r.closing, tagged: r.tagged, remaining: r.remaining, pending: r.pending,
        })),
      };
      name = `cms-settlement-month-${month}`;
    } else {
      const p = readHistoryParams(sp);
      const data = await loadHistoryForExport(sb, inst, p, MAX_ROWS);
      const columns: Column[] = [
        { key: "id", label: t("colId"), type: "text" }, { key: "inst", label: t("colInstitution"), type: "text" },
        { key: "code", label: t("colCode"), type: "text" }, { key: "for", label: t("colFor"), type: "text" },
        { key: "method", label: t("colMethod"), type: "text" }, { key: "paid", label: t("colPaidOn"), type: "text" },
        { key: "ref", label: t("colReference"), type: "text" }, { key: "amount", label: t("colAmount"), type: "money" },
        { key: "status", label: t("colStatus"), type: "text" }, { key: "approved", label: t("colApproved"), type: "text" },
        { key: "reversed", label: t("colReversed"), type: "text" }, { key: "reason", label: t("colReason"), type: "text" },
      ];
      result = {
        title: t("historyTitle"), columns,
        note: data.truncated ? t("truncated", { max: String(MAX_ROWS) }) : t("historyNote"),
        rows: data.rows.map((r) => ({
          id: r.psNo ?? "", inst: institutionName({ name: r.instName, name_bn: r.instNameBn }, locale), code: r.instCode,
          for: r.tagged ? r.forMonth : `${r.forMonth} *`, method: r.method ? tp(`method.${r.method}`) : "", paid: r.paidOn ?? "",
          ref: r.reference ?? "", amount: r.amount, status: tp(`status.${r.status}`),
          approved: r.approvedAt ? formatDate(r.approvedAt, locale) : "", reversed: r.reversedAt ? formatDate(r.reversedAt, locale) : "",
          reason: r.reversalReason ?? r.reviewNote ?? "",
        })),
      };
      name = "cms-remittance-history";
    }
  } catch (e) { console.error("settlement export failed:", e); return new NextResponse("Export failed", { status: 500 }); }

  const file = `${name}-${dhakaToday()}`;
  const common = { "Cache-Control": "private, no-store" };
  if (format === "xlsx") {
    return new NextResponse(new Uint8Array(await toXlsx(result)), { headers: { ...common,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${file}.xlsx"` } });
  }
  return new NextResponse(toCsv(result), { headers: { ...common, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}.csv"` } });
}
