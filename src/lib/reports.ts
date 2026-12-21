import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { formatDate, formatMonth, institutionName } from "@/i18n/format";
import { compareMoney, sumMoney } from "@/lib/money";
import { formatStudentNo } from "@/lib/student-no";

// Reports (Phase 4c). Every total comes from SQL (migration 017), every list is one page from the database
// (performance rules B1/B2). Exports read 1000 rows at a time up to EXPORT_MAX and say so when they stop.

export const REPORTS = ["monthly", "payments", "dues", "institutions"] as const;
export type ReportId = (typeof REPORTS)[number];
export type Column = { key: string; label: string; type: "text" | "money" | "date" };
/** A finished table for CSV/XLSX. `note` travels with the file (basis of the numbers, truncation). */
export type ReportResult = { title: string; columns: Column[]; rows: Record<string, string | number | null>[]; note?: string };

export const REPORT_PAGE = 50;
export const EXPORT_MAX = 5000;
export const MAX_MONTHS = 36;

const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const int = z.coerce.number().int();
/** URL → params. Months come either as from/to=YYYY-MM (links, export) or as the form's year + month selects. */
export const paramsSchema = z.object({
  report: z.enum(REPORTS).catch("monthly"),
  from: ym.optional().catch(undefined), to: ym.optional().catch(undefined),
  fy: int.min(2000).max(2100).optional().catch(undefined), fm: int.min(1).max(12).optional().catch(undefined),
  ty: int.min(2000).max(2100).optional().catch(undefined), tm: int.min(1).max(12).optional().catch(undefined),
  inst: z.string().uuid().optional().catch(undefined),
  page: int.min(1).max(100000).catch(1),
  format: z.enum(["csv", "xlsx"]).catch("csv"),
});
export type ReportParams = { report: ReportId; from: string; to: string; inst: string | null; page: number; format: "csv" | "xlsx"; clamped: boolean };

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-12" + n months. */
export function addMonths(m: string, n: number): string {
  const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
/** Current Asia/Dhaka month, "YYYY-MM" (Dhaka has no DST). */
export function dhakaMonth(offset = 0): string {
  const now = new Date(Date.now() + 6 * 3600_000);
  return addMonths(`${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}`, offset);
}

type MonthInput = { from?: string; to?: string; fy?: number; fm?: number; ty?: number; tm?: number };
/** Month range from the URL: swapped if reversed, never past this month, at most `max` months (older end moves). */
export function monthRange(p: MonthInput, back: number, max = MAX_MONTHS): { from: string; to: string; clamped: boolean } {
  const now = dhakaMonth(0);
  let from = p.fy && p.fm ? `${p.fy}-${pad(p.fm)}` : p.from ?? addMonths(now, -back);
  let to = p.ty && p.tm ? `${p.ty}-${pad(p.tm)}` : p.to ?? now;
  if (from > to) [from, to] = [to, from];
  if (to > now) to = now;
  if (from > to) from = to;
  let clamped = false;
  if (from < addMonths(to, -(max - 1))) { from = addMonths(to, -(max - 1)); clamped = true; }
  return { from, to, clamped };
}

/** Defaults: the last 6 months, at most MAX_MONTHS. */
export function readParams(raw: Record<string, string | undefined>, isSuper: boolean): ReportParams {
  const p = paramsSchema.parse(raw);
  const { from, to, clamped } = monthRange(p, 5);
  const report = p.report === "institutions" && !isSuper ? "monthly" : p.report;
  return { report, from, to, inst: isSuper ? p.inst ?? null : null, page: p.page, format: p.format, clamped };
}

const money = (v: unknown): string => sumMoney([v as string | number | null | undefined]);
const must = <D,>(r: { data: D | null; error: { message: string } | null }, what: string): D => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as D;
};
const monthStart = (m: string) => `${m}-01`;
const dhakaStart = (m: string) => `${m}-01T00:00:00+06:00`;

/** expenses = paid by the institution; hq_expenses = paid by head office (027). net = income − both. */
export type MonthlyRow = { month: string; collections: string; other_income: string; expenses: string; hq_expenses: string; net: string };
export type PaymentRow = { id: string; receiptNo: string; paidAt: string; inst: { name: string; name_bn: string | null; code: string };
  studentCode: string; student: string; method: string; amount: string; status: "confirmed" | "voided" };
export type DuesRow = { id: string; inst: { name: string; name_bn: string | null; code: string }; studentCode: string; student: string;
  className: string | null; totalDue: string; totalPaid: string; outstanding: string; oldest: string | null };
export type InstitutionRow = { id: string; name: string; name_bn: string | null; code: string; collections: string; other_income: string;
  expenses: string; hq_expenses: string; approved: string; pending: string; available: string };
// 6b: no owner's net in this cross-institution view; it is shown only inside each institution's own page.

export type ReportData =
  | { kind: "monthly"; months: MonthlyRow[]; total: MonthlyRow }
  | { kind: "payments"; rows: PaymentRow[]; count: number; summary: { confirmedCount: number; confirmedTotal: string; voidedCount: number } }
  | { kind: "dues"; rows: DuesRow[]; count: number; summary: { owing: number; outstanding: string } }
  | { kind: "institutions"; rows: InstitutionRow[] };

/** Monthly rows + the SQL total row (migration 017). Also used by the Institution Admin dashboard. */
export async function monthly(sb: SupabaseClient, from: string, to: string, inst: string | null): Promise<{ months: MonthlyRow[]; total: MonthlyRow }> {
  const data = must<Record<string, unknown>[]>(await sb.rpc("report_monthly", { p_from: monthStart(from), p_to: monthStart(to), p_inst: inst }), "report_monthly");
  const rows = data.map((r) => ({ month: r.month ? String(r.month).slice(0, 7) : "", collections: money(r.collections),
    other_income: money(r.other_income), expenses: money(r.expenses), hq_expenses: money(r.hq_expenses), net: money(r.net) }));
  const total = rows.find((r) => !r.month) ?? { month: "", collections: "0.00", other_income: "0.00", expenses: "0.00", hq_expenses: "0.00", net: "0.00" };
  return { months: rows.filter((r) => r.month), total };
}

const PAY_SELECT = "id, receipt_no, paid_at, amount, method, status, institutions(name, name_bn, code), students(student_no, full_name)";
function paymentsQuery(sb: SupabaseClient, p: ReportParams, count: boolean) {
  let q = sb.from("payments").select(PAY_SELECT, count ? { count: "exact" } : undefined)
    .gte("paid_at", dhakaStart(p.from)).lt("paid_at", dhakaStart(addMonths(p.to, 1)));
  if (p.inst) q = q.eq("institution_id", p.inst);
  return q.order("paid_at", { ascending: false }).order("id", { ascending: false });
}
const toPayment = (r: Record<string, unknown>): PaymentRow => {
  const i = (r.institutions ?? {}) as { name?: string; name_bn?: string | null; code?: string };
  const s = (r.students ?? {}) as { student_no?: string; full_name?: string };
  return { id: r.id as string, receiptNo: (r.receipt_no as string) ?? "", paidAt: r.paid_at as string,
    inst: { name: i.name ?? "", name_bn: i.name_bn ?? null, code: i.code ?? "" }, studentCode: formatStudentNo(s.student_no), student: s.full_name ?? "",
    method: r.method as string, amount: money(r.amount), status: r.status === "voided" ? "voided" : "confirmed" };
};

const DUES_SELECT = "student_id, outstanding, total_due, total_paid, oldest_unpaid_month, institutions:institution_id(name, name_bn, code), students:student_id(student_no, full_name, classes(name))";
function duesQuery(sb: SupabaseClient, p: ReportParams, count: boolean) {
  let q = sb.from("v_student_dues").select(DUES_SELECT, count ? { count: "exact" } : undefined).gt("outstanding", 0);
  if (p.inst) q = q.eq("institution_id", p.inst);
  return q.order("outstanding", { ascending: false }).order("student_id");
}
const toDues = (r: Record<string, unknown>): DuesRow => {
  const i = (r.institutions ?? {}) as { name?: string; name_bn?: string | null; code?: string };
  const s = (r.students ?? {}) as { student_no?: string; full_name?: string; classes?: { name?: string } | null };
  return { id: r.student_id as string, inst: { name: i.name ?? "", name_bn: i.name_bn ?? null, code: i.code ?? "" },
    studentCode: formatStudentNo(s.student_no), student: s.full_name ?? "", className: s.classes?.name ?? null,
    totalDue: money(r.total_due), totalPaid: money(r.total_paid), outstanding: money(r.outstanding),
    oldest: r.oldest_unpaid_month ? String(r.oldest_unpaid_month).slice(0, 7) : null };
};

async function institutions(sb: SupabaseClient): Promise<InstitutionRow[]> {
  // One row per institution (small table). PostgREST cannot embed through a view, so both are read and joined here.
  const [fin, inst] = await Promise.all([
    sb.from("v_institution_financials").select("institution_id, collections, other_income, expenses, hq_expenses, approved_remittance, pending_remittance, available"),
    sb.from("institutions").select("id, name, name_bn, code"),
  ]);
  const byId = new Map(must<{ id: string; name: string; name_bn: string | null; code: string }[]>(inst, "institutions").map((i) => [i.id, i]));
  return must<Record<string, unknown>[]>(fin, "v_institution_financials").map((r) => {
    const i = byId.get(r.institution_id as string);
    return { id: r.institution_id as string, name: i?.name ?? "—", name_bn: i?.name_bn ?? null, code: i?.code ?? "",
      collections: money(r.collections), other_income: money(r.other_income), expenses: money(r.expenses), hq_expenses: money(r.hq_expenses),
      approved: money(r.approved_remittance), pending: money(r.pending_remittance), available: money(r.available) };
  }).sort((a, b) => compareMoney(b.collections, a.collections) || a.code.localeCompare(b.code));
}

/** What the Reports screen shows: one page and the SQL summary for that report. */
export async function loadReport(sb: SupabaseClient, p: ReportParams): Promise<ReportData> {
  const from = (p.page - 1) * REPORT_PAGE, to = from + REPORT_PAGE - 1;
  if (p.report === "monthly") return { kind: "monthly", ...(await monthly(sb, p.from, p.to, p.inst)) };
  if (p.report === "payments") {
    const [list, sum] = await Promise.all([
      paymentsQuery(sb, p, true).range(from, to),
      sb.rpc("report_payments_summary", { p_from: monthStart(p.from), p_to: monthStart(p.to), p_inst: p.inst }),
    ]);
    const s = must<Record<string, unknown>[]>(sum, "report_payments_summary")[0] ?? {};
    return { kind: "payments", rows: must<Record<string, unknown>[]>(list, "payments").map(toPayment), count: list.count ?? 0,
      summary: { confirmedCount: Number(s.confirmed_count ?? 0), confirmedTotal: money(s.confirmed_total), voidedCount: Number(s.voided_count ?? 0) } };
  }
  if (p.report === "dues") {
    const [list, sum] = await Promise.all([duesQuery(sb, p, true).range(from, to), sb.rpc("report_dues_summary", { p_inst: p.inst })]);
    const s = must<Record<string, unknown>[]>(sum, "report_dues_summary")[0] ?? {};
    return { kind: "dues", rows: must<Record<string, unknown>[]>(list, "v_student_dues").map(toDues), count: list.count ?? 0,
      summary: { owing: Number(s.students_owing ?? 0), outstanding: money(s.outstanding) } };
  }
  return { kind: "institutions", rows: await institutions(sb) };
}

/** Read a list 1000 rows at a time, at most EXPORT_MAX; `truncated` when every chunk was full. */
async function chunks<R>(read: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  map: (r: Record<string, unknown>) => R): Promise<{ rows: R[]; truncated: boolean }> {
  const out: R[] = [];
  for (let a = 0; a < EXPORT_MAX; a += 1000) {
    const r = await read(a, Math.min(a + 999, EXPORT_MAX - 1));
    const page = (must<unknown[]>(r, "export") ?? []).map((x) => map(x as Record<string, unknown>));
    out.push(...page);
    if (page.length < 1000) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

/** The whole report as a table for CSV/XLSX, labelled in the reader's language. */
export async function buildExport(sb: SupabaseClient, p: ReportParams, isSuper: boolean, locale: Locale): Promise<ReportResult> {
  const t = await getTranslations({ locale, namespace: "reports" });
  const tm = await getTranslations({ locale, namespace: "payments.method" });
  const range = t("rangeNote", { from: formatMonth(p.from, locale), to: formatMonth(p.to, locale) });
  const cut = (truncated: boolean) => (truncated ? ` ${t("exportTruncated", { max: String(EXPORT_MAX) })}` : "");
  const instCol: Column[] = isSuper ? [{ key: "institution", label: t("col.institution"), type: "text" }] : [];

  if (p.report === "monthly") {
    const { months, total } = await monthly(sb, p.from, p.to, p.inst);
    return { title: t("names.monthly"), note: `${range} ${t("notes.monthly")}`,
      columns: [{ key: "month", label: t("col.month"), type: "text" }, { key: "collections", label: t("col.collections"), type: "money" },
        { key: "other_income", label: t("col.otherIncome"), type: "money" }, { key: "expenses", label: t("col.expenses"), type: "money" },
        { key: "hq_expenses", label: t("col.hqExpenses"), type: "money" }, { key: "net", label: t("col.net"), type: "money" }],
      rows: [...months.map((m) => ({ ...m, month: formatMonth(m.month, locale) })), { ...total, month: t("total") }] };
  }
  if (p.report === "payments") {
    const { rows, truncated } = await chunks((a, b) => paymentsQuery(sb, p, false).range(a, b), toPayment);
    return { title: t("names.payments"), note: `${range} ${t("notes.payments")}${cut(truncated)}`,
      columns: [{ key: "receipt", label: t("col.receipt"), type: "text" }, { key: "date", label: t("col.date"), type: "date" }, ...instCol,
        { key: "code", label: t("col.studentId"), type: "text" }, { key: "student", label: t("col.student"), type: "text" },
        { key: "method", label: t("col.method"), type: "text" }, { key: "amount", label: t("col.amount"), type: "money" },
        { key: "status", label: t("col.status"), type: "text" }],
      rows: rows.map((r) => ({ receipt: r.receiptNo, date: formatDate(r.paidAt, locale), institution: institutionName(r.inst, locale),
        code: r.studentCode, student: r.student, method: tm.has(r.method as never) ? tm(r.method as never) : r.method, amount: r.amount,
        status: t(`status.${r.status}`) })) };
  }
  if (p.report === "dues") {
    const { rows, truncated } = await chunks((a, b) => duesQuery(sb, p, false).range(a, b), toDues);
    return { title: t("names.dues"), note: `${t("notes.dues")}${cut(truncated)}`,
      columns: [...instCol, { key: "code", label: t("col.studentId"), type: "text" }, { key: "student", label: t("col.student"), type: "text" },
        { key: "class", label: t("col.class"), type: "text" }, { key: "due", label: t("col.totalDue"), type: "money" },
        { key: "paid", label: t("col.paid"), type: "money" }, { key: "out", label: t("col.outstanding"), type: "money" },
        { key: "oldest", label: t("col.oldest"), type: "text" }],
      rows: rows.map((r) => ({ institution: institutionName(r.inst, locale), code: r.studentCode, student: r.student, class: r.className ?? "",
        due: r.totalDue, paid: r.totalPaid, out: r.outstanding, oldest: r.oldest ? formatMonth(r.oldest, locale) : "" })) };
  }
  const rows = await institutions(sb);
  return { title: t("names.institutions"), note: t("notes.institutions"),
    columns: [{ key: "name", label: t("col.institution"), type: "text" }, { key: "code", label: t("col.code"), type: "text" },
      { key: "collections", label: t("col.collections"), type: "money" }, { key: "other_income", label: t("col.otherIncome"), type: "money" },
      { key: "expenses", label: t("col.expenses"), type: "money" }, { key: "hq_expenses", label: t("col.hqExpenses"), type: "money" },
      { key: "approved", label: t("col.approved"), type: "money" }, { key: "pending", label: t("col.pending"), type: "money" },
      { key: "available", label: t("col.available"), type: "money" }],
    rows: rows.map((r) => ({ ...r, name: institutionName(r, locale) })) };
}
