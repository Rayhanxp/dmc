import "server-only";
import { contactEmail } from "@/lib/login-id";
import { formatStudentNo } from "@/lib/student-no";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import { signMedia } from "@/lib/media/sign";
import type { StudentStatus } from "@/lib/validators/students";
import {
  ADMIN_PAGE, SA_FINANCE_PAGE, SA_STUDENT_PAGE,
  type AdminParams, type AdminTab, type SaFinanceParams, type SaStudentParams,
} from "@/lib/sa-params";

// The Super Admin's four 6b pages (migration 031). Every figure comes from SQL (rule 12): rows, totals and counts are
// one call each, read in one parallel wave. Nothing is summed here. RLS / the SQL functions' own Super Admin check decide.

const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? []) as T;
}

export type InstitutionOption = { id: string; name: string; name_bn: string | null; code: string };
/** Every institution (a handful; ≤ 500), for the filters. */
const institutionOptions = (sb: SupabaseClient) =>
  sb.from("institutions").select("id, name, name_bn, code").order("name").limit(500);

// ───────── 1. Students ─────────
export type SaStudentRow = {
  id: string; institutionId: string; institution: { name: string; name_bn: string | null; code: string }; /** formatted student ID (035) */ code: string; name: string;
  className: string | null; classNameBn: string | null; status: StudentStatus;
  outstanding: string; lastPaidAt: string | null; photo: string | null;
};
export type SaStudents = {
  rows: SaStudentRow[]; total: number;
  counts: Record<StudentStatus, number>; totalDue: string; studentsWithDue: number; institutionsActive: number;
  institutions: InstitutionOption[]; classes: { id: string; name: string; name_bn: string | null }[];
};

/** Layout + 4: the page (dues per row in SQL), the overview, institutions, and that institution's classes (only when one
 *  is chosen; otherwise no call). Then + 1 Storage call that signs every thumbnail on the page (none when no photo). */
export async function loadSaStudents(sb: SupabaseClient, p: SaStudentParams): Promise<SaStudents> {
  const [list, ov, insts, classes] = await Promise.all([
    sb.rpc("sa_student_list", {
      p_inst: p.inst, p_class: p.classId, p_status: p.status === "all" ? null : p.status, p_q: p.q, p_dues_only: p.duesOnly,
      p_limit: SA_STUDENT_PAGE, p_offset: (p.page - 1) * SA_STUDENT_PAGE,
    }),
    sb.rpc("sa_student_overview", { p_inst: p.inst }),
    institutionOptions(sb),
    p.inst ? sb.from("classes").select("id, name, name_bn").eq("institution_id", p.inst).order("sort_order").order("name").limit(300) : null,
  ]);
  type R = { id: string; institution_id: string; institution_name: string; institution_name_bn: string | null; institution_code: string;
    student_no: string; full_name: string; class_name: string | null; class_name_bn: string | null;
    status: StudentStatus; outstanding: string; last_paid_at: string | null; photo_thumb_path: string | null; total: number | string };
  const rows = must<R[]>(list, "sa_student_list");
  const urls = await signMedia(sb, rows.map((r) => r.photo_thumb_path));
  const o = must<{ counts?: Partial<Record<StudentStatus, number>>; total_due?: string; students_with_due?: number; institutions?: number }>(ov, "sa_student_overview");
  return {
    rows: rows.map((r) => ({ id: r.id, institutionId: r.institution_id,
      institution: { name: r.institution_name, name_bn: r.institution_name_bn, code: r.institution_code },
      code: formatStudentNo(r.student_no), name: r.full_name, className: r.class_name, classNameBn: r.class_name_bn,
      status: r.status, outstanding: money(r.outstanding), lastPaidAt: r.last_paid_at,
      photo: r.photo_thumb_path ? urls[r.photo_thumb_path] ?? null : null })),
    total: Number(rows[0]?.total ?? 0),
    counts: { active: Number(o.counts?.active ?? 0), inactive: Number(o.counts?.inactive ?? 0), graduated: Number(o.counts?.graduated ?? 0) },
    totalDue: money(o.total_due), studentsWithDue: Number(o.students_with_due ?? 0), institutionsActive: Number(o.institutions ?? 0),
    institutions: must<InstitutionOption[]>(insts, "institutions"),
    classes: classes ? must<{ id: string; name: string; name_bn: string | null }[]>(classes, "classes") : [],
  };
}

// ───────── 2. Financial summary ─────────
export type SummaryFigures = { collections: string; expenses: string; hqExpenses: string; received: string; cash: string; dues: string; owing: number };
export type SummaryRow = SummaryFigures & { id: string; name: string; name_bn: string | null; code: string; status: "active" | "inactive" };
export type SummaryMonth = { month: string; collections: string; expenses: string };
export type FinancialSummary = { rows: SummaryRow[]; total: SummaryFigures; months: SummaryMonth[] };

type RawFig = { collections?: unknown; expenses?: unknown; hq_expenses?: unknown; received?: unknown; cash?: unknown; dues?: unknown; owing?: unknown };
const fig = (r: RawFig | undefined): SummaryFigures => ({ collections: money(r?.collections), expenses: money(r?.expenses), hqExpenses: money(r?.hq_expenses),
  received: money(r?.received), cash: money(r?.cash), dues: money(r?.dues), owing: Number(r?.owing ?? 0) });

/** Layout + 1: financial_summary (rows, total row and months, all in SQL). Also feeds the CSV. */
export async function loadFinancialSummary(sb: SupabaseClient, from: string, to: string): Promise<FinancialSummary> {
  const d = must<{ rows?: (RawFig & { id: string; name: string; name_bn: string | null; code: string; status: "active" | "inactive" })[];
    total?: RawFig; months?: { month: string; collections: unknown; expenses: unknown }[] }>(
    await sb.rpc("financial_summary", { p_from: from, p_to: to }), "financial_summary");
  return {
    rows: (d.rows ?? []).map((r) => ({ id: r.id, name: r.name, name_bn: r.name_bn, code: r.code, status: r.status, ...fig(r) })),
    total: fig(d.total),
    months: (d.months ?? []).map((m) => ({ month: m.month, collections: money(m.collections), expenses: money(m.expenses) })),
  };
}

// ───────── 3. Income & expenses ─────────
export type SaFinanceRow = {
  kind: "expense" | "income"; id: string; institutionId: string; institutionCode: string; date: string;
  categoryCode: string | null; categoryName: string | null; note: string | null; paidBy: "institution" | "headquarters";
  amount: string; status: "confirmed" | "voided"; recorder: string | null;
};
export type SaFinanceTotals = { institution: string; institutionCount: number; hq: string; hqCount: number; income: string; incomeCount: number;
  totalExpenses: string; counts: { all: number; expense: number; income: number } };
export type SaCategory = { id: string; kind: "expense" | "income"; code: string | null; name: string | null; active: boolean };
export type SaFinance = { rows: SaFinanceRow[]; total: number; totals: SaFinanceTotals; institutions: InstitutionOption[]; categories: SaCategory[] };

type RawEntry = { kind: SaFinanceRow["kind"]; id: string; institution_id: string; institution_code: string; entry_date: string;
  category_code: string | null; category_name: string | null; note: string | null; paid_by: SaFinanceRow["paidBy"]; amount: string;
  status: SaFinanceRow["status"]; recorder_name: string | null; total_count: number | string };
export const toSaFinanceRow = (r: RawEntry): SaFinanceRow => ({ kind: r.kind, id: r.id, institutionId: r.institution_id, institutionCode: r.institution_code,
  date: String(r.entry_date).slice(0, 10), categoryCode: r.category_code, categoryName: r.category_name, note: r.note, paidBy: r.paid_by,
  amount: money(r.amount), status: r.status, recorder: r.recorder_name });
export type RawSaFinanceEntry = RawEntry;

/** Filters as the two SQL functions take them (the page and the CSV use the same). */
export const saFinanceArgs = (p: SaFinanceParams) => ({ p_inst: p.inst, p_month: `${p.month}-01`, p_category: p.cat, p_category_code: p.code, p_paid_by: p.by });

/** Layout + 3: one page of rows, the four cards and the tab counts (same filters), institutions; + 1 for that institution's
 *  own categories when one is chosen (built-in codes need no query). */
export async function loadSaFinance(sb: SupabaseClient, p: SaFinanceParams): Promise<SaFinance> {
  const a = saFinanceArgs(p);
  const [list, tot, insts, cats] = await Promise.all([
    sb.rpc("sa_finance_entries", { ...a, p_type: p.type, p_limit: SA_FINANCE_PAGE, p_offset: (p.page - 1) * SA_FINANCE_PAGE }),
    sb.rpc("sa_finance_totals", a),
    institutionOptions(sb),
    p.inst ? sb.from("finance_categories").select("id, kind, code, name, active").eq("institution_id", p.inst)
      .order("kind").order("sort_order").order("name").limit(300) : null,
  ]);
  const rows = must<RawEntry[]>(list, "sa_finance_entries");
  const t = must<Record<string, unknown> & { counts?: { all?: number; expense?: number; income?: number } }>(tot, "sa_finance_totals");
  return {
    rows: rows.map(toSaFinanceRow), total: Number(rows[0]?.total_count ?? 0),
    totals: { institution: money(t.institution), institutionCount: Number(t.institution_count ?? 0), hq: money(t.hq), hqCount: Number(t.hq_count ?? 0),
      income: money(t.income), incomeCount: Number(t.income_count ?? 0), totalExpenses: money(t.total_expenses),
      counts: { all: Number(t.counts?.all ?? 0), expense: Number(t.counts?.expense ?? 0), income: Number(t.counts?.income ?? 0) } },
    institutions: must<InstitutionOption[]>(insts, "institutions"),
    categories: cats ? must<SaCategory[]>(cats, "finance_categories") : [],
  };
}

// ───────── 4. Admin management ─────────
export type AdminStatus = "active" | "invited" | "inactive";
export type AdminListRow = {
  id: string; name: string; loginId: string | null; role: "super_admin" | "institution_admin"; email: string | null; status: AdminStatus; reason: string | null;
  institution: { id: string; code: string; name: string; name_bn: string | null } | null; lastSignInAt: string | null; avatar: string | null;
};
export type AdminList = { rows: AdminListRow[]; total: number; counts: Record<AdminTab, number>; institutions: InstitutionOption[] };

/** Layout + 2: admin_list (rows, tab counts and total in one call; email and last sign-in from auth.users) and institutions.
 *  + 1 Storage call for avatars (none when nobody has one). */
export async function loadAdmins(sb: SupabaseClient, p: AdminParams): Promise<AdminList> {
  const [list, insts] = await Promise.all([
    sb.rpc("admin_list", { p_tab: p.tab, p_q: p.q, p_limit: ADMIN_PAGE, p_offset: (p.page - 1) * ADMIN_PAGE }),
    institutionOptions(sb),
  ]);
  type R = { id: string; login_id: string | null; full_name: string; role: AdminListRow["role"]; email: string | null; status: AdminStatus; status_reason: string | null;
    institution_id: string | null; institution_code: string | null; institution_name: string | null; institution_name_bn: string | null;
    avatar_thumb_path: string | null; last_sign_in_at: string | null; total: number };
  const d = must<{ rows?: R[]; counts?: Partial<Record<AdminTab, number>> }>(list, "admin_list");
  const rows = d.rows ?? [];
  const urls = await signMedia(sb, rows.map((r) => r.avatar_thumb_path));
  return {
    rows: rows.map((r) => ({ id: r.id, name: r.full_name, loginId: r.login_id ?? null, role: r.role, email: contactEmail(r.email), status: r.status, reason: r.status_reason,
      institution: r.institution_id ? { id: r.institution_id, code: r.institution_code ?? "", name: r.institution_name ?? "", name_bn: r.institution_name_bn } : null,
      lastSignInAt: r.last_sign_in_at, avatar: r.avatar_thumb_path ? urls[r.avatar_thumb_path] ?? null : null })),
    total: Number(rows[0]?.total ?? 0),
    counts: { all: Number(d.counts?.all ?? 0), institution: Number(d.counts?.institution ?? 0), super: Number(d.counts?.super ?? 0), inactive: Number(d.counts?.inactive ?? 0) },
    institutions: must<InstitutionOption[]>(insts, "institutions"),
  };
}
