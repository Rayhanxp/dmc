import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { loadInstitutionRows } from "@/lib/institution-data";
import { toCsv, toXlsx } from "@/lib/export";
import { dhakaToday, isIsoDate, resolvePeriod } from "@/lib/period";
import { formatRange, institutionName } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { Column, ReportResult } from "@/lib/reports";

export const runtime = "nodejs";

const params = z.object({
  from: z.string().refine(isIsoDate), to: z.string().refine(isIsoDate), format: z.enum(["csv", "xlsx"]).default("xlsx"),
});

/** The Overview's institution table for one period, as Excel or CSV. Super Admin only; RLS applies to every query. */
export async function GET(req: Request) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  if (me.role !== "super_admin" || !me.passwordSetAt) return new NextResponse("Forbidden", { status: 403 });
  const parsed = params.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return new NextResponse("Bad request", { status: 400 });
  const period = resolvePeriod({ p: "custom", from: parsed.data.from, to: parsed.data.to }, dhakaToday());
  if (period.invalid) return new NextResponse("Bad request", { status: 400 });

  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("overview.export");
  let rows;
  try { rows = await loadInstitutionRows(await createClient(), period.from, period.to); }
  catch (e) { console.error("overview export failed:", e); return new NextResponse("Export failed", { status: 500 }); }

  const range = formatRange(period.from, period.to, locale);
  const columns: Column[] = [
    { key: "name", label: t("colName"), type: "text" }, { key: "code", label: t("colCode"), type: "text" },
    { key: "status", label: t("colStatus"), type: "text" }, { key: "students", label: t("colStudents"), type: "text" },
    { key: "collections", label: t("colCollections", { range }), type: "money" }, { key: "other_income", label: t("colOtherIncome", { range }), type: "money" },
    { key: "expenses", label: t("colExpenses", { range }), type: "money" }, { key: "approved", label: t("colApproved", { range }), type: "money" },
    { key: "outstanding", label: t("colDues"), type: "money" }, { key: "pending", label: t("colPending"), type: "money" },
  ];
  const result: ReportResult = {
    title: t("title"), columns,
    rows: rows.map((r) => ({ name: institutionName(r, locale), code: r.code, status: r.status === "active" ? t("active") : t("inactive"),
      students: String(r.studentsTotal), collections: r.collections, other_income: r.otherIncome, expenses: r.expenses,
      approved: r.approved, outstanding: r.outstanding, pending: r.pending })),
  };
  const name = `kosh-overview-${period.from}_${period.to}`;
  const common = { "Cache-Control": "private, no-store" };
  if (parsed.data.format === "xlsx") {
    return new NextResponse(new Uint8Array(await toXlsx(result)), { headers: { ...common,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"` } });
  }
  return new NextResponse(toCsv(result), { headers: { ...common, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
