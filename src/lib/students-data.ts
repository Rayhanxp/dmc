import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { subMoney, sumMoney } from "@/lib/money";
import type { StudentStatus } from "@/lib/validators/students";

// Students list and profile (migration 020). Every list is one page from SQL (rule 12): the list, its total and each
// row's dues come from student_list() in one query; counts and sections from student_filters(). The institution id
// comes from the session and is passed explicitly so the indexes on (institution_id, …) are used; RLS still decides.

export const STUDENT_PAGE = 50;
export const PAYMENT_PAGE = 10;
const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return (r.data ?? []) as T;
}

const int = z.coerce.number().int();
const listSchema = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  class: z.string().uuid().optional().catch(undefined),
  section: z.string().trim().max(20).optional().catch(undefined),
  status: z.enum(["active", "inactive", "graduated", "all"]).optional().catch(undefined),
  page: int.min(1).max(100000).catch(1),
});
export type ListParams = { q: string | null; classId: string | null; section: string | null; status: StudentStatus | "all"; page: number };
export function readListParams(raw: Record<string, string | undefined>): ListParams {
  const p = listSchema.parse(raw);
  return { q: p.q || null, classId: p.class ?? null, section: p.section || null, status: p.status ?? "active", page: p.page };
}

export type ClassOption = { id: string; name: string; name_bn: string | null; fees: { feeTypeId: string; amount: string }[] };
export type FeeOption = { id: string; name: string; nameBn: string | null; frequency: "monthly" | "one_time"; amount: string; admissionOnly: boolean };
export type StudentRow = {
  id: string; code: string; name: string; classId: string | null; section: string | null; roll: number | null;
  guardianName: string | null; guardianPhone: string | null; status: StudentStatus; outstanding: string;
};
export type StudentList = {
  rows: StudentRow[]; total: number; counts: Record<StudentStatus, number>; sections: string[];
  classes: ClassOption[]; feeTypes: FeeOption[];
};

/** Classes (open ones, with their default fees) and active fee categories: used by the filters and the dialogs. */
function optionQueries(sb: SupabaseClient) {
  return [
    sb.from("classes").select("id, name, name_bn, class_fees(fee_type_id, amount)").is("archived_at", null).order("sort_order").order("name").limit(300),
    sb.from("fee_types").select("id, name, name_bn, frequency, default_amount, admission_only").eq("is_active", true).order("name").limit(200),
  ] as const;
}
type CL = { id: string; name: string; name_bn: string | null; class_fees: { fee_type_id: string; amount: string }[] | null };
type FT = { id: string; name: string; name_bn: string | null; frequency: "monthly" | "one_time"; default_amount: string; admission_only: boolean };
const toClass = (c: CL): ClassOption => ({ id: c.id, name: c.name, name_bn: c.name_bn, fees: (c.class_fees ?? []).map((f) => ({ feeTypeId: f.fee_type_id, amount: money(f.amount) })) });
const toFee = (f: FT): FeeOption => ({ id: f.id, name: f.name, nameBn: f.name_bn, frequency: f.frequency, amount: money(f.default_amount), admissionOnly: !!f.admission_only });

/** 4 queries in one parallel wave. */
export async function loadStudentList(sb: SupabaseClient, inst: string, p: ListParams): Promise<StudentList> {
  const [cl, ft] = optionQueries(sb);
  const [list, filters, classes, fees] = await Promise.all([
    sb.rpc("student_list", {
      p_class: p.classId, p_section: p.section, p_status: p.status === "all" ? null : p.status, p_q: p.q,
      p_limit: STUDENT_PAGE, p_offset: (p.page - 1) * STUDENT_PAGE, p_inst: inst,
    }),
    sb.rpc("student_filters", { p_inst: inst }),
    cl, ft,
  ]);
  type LR = { id: string; student_code: string; full_name: string; class_id: string | null; section: string | null; roll: number | null;
    guardian_name: string | null; guardian_phone: string | null; status: StudentStatus; outstanding: string; total: number };
  const rows = must<LR[]>(list, "student_list");
  const f = must<{ counts?: Partial<Record<StudentStatus, number>>; sections?: string[] }>(filters, "student_filters");
  return {
    rows: rows.map((r) => ({ id: r.id, code: r.student_code, name: r.full_name, classId: r.class_id, section: r.section, roll: r.roll,
      guardianName: r.guardian_name, guardianPhone: r.guardian_phone, status: r.status, outstanding: money(r.outstanding) })),
    total: Number(rows[0]?.total ?? 0),
    counts: { active: Number(f.counts?.active ?? 0), inactive: Number(f.counts?.inactive ?? 0), graduated: Number(f.counts?.graduated ?? 0) },
    sections: f.sections ?? [],
    classes: must<CL[]>(classes, "classes").map(toClass),
    feeTypes: must<FT[]>(fees, "fee_types").map(toFee),
  };
}

export type Assignment = {
  id: string; feeTypeId: string; name: string; nameBn: string | null; frequency: "monthly" | "one_time"; amount: string; admissionOnly: boolean;
  start: string; end: string | null; active: boolean; endedReason: "status" | "class_change" | "fee_change" | null;
};
export type DueRow = { period: string; name: string; nameBn: string | null; due: string; paid: string; outstanding: string };
export type HistoryRow = { kind: "admission" | "change" | "promotion"; from: string | null; fromBn: string | null; to: string | null; toBn: string | null; month: string; reason: string | null; at: string };
export type PaymentRow = { id: string; receipt: string; amount: string; method: string; paidAt: string; status: "confirmed" | "voided" };
export type StudentProfile = {
  student: {
    id: string; code: string; name: string; classId: string | null; className: string | null; classNameBn: string | null; section: string | null; roll: number | null;
    guardianName: string | null; guardianPhone: string | null; address: string | null; admittedOn: string; status: StudentStatus;
    statusReason: string | null; statusChangedAt: string | null; /** Admitted in Kosh this month (admission-only fees allowed). */ admittedThisMonth: boolean;
  };
  assignments: Assignment[]; history: HistoryRow[]; dues: DueRow[]; thisMonth: string;
  totals: { due: string; paid: string; outstanding: string };
  payments: PaymentRow[]; paymentCount: number;
  classes: ClassOption[]; feeTypes: FeeOption[];
};

/** 4 queries in one parallel wave (profile, one page of payments, class and fee options). Null when not visible. */
export async function loadStudentProfile(sb: SupabaseClient, inst: string, id: string, paymentPage: number): Promise<StudentProfile | null> {
  const [cl, ft] = optionQueries(sb);
  const from = (paymentPage - 1) * PAYMENT_PAGE;
  const [prof, pays, classes, fees] = await Promise.all([
    sb.rpc("student_profile", { p_id: id }),
    sb.from("payments").select("id, receipt_no, amount, method, paid_at, status", { count: "exact" })
      .eq("institution_id", inst).eq("student_id", id).order("paid_at", { ascending: false }).order("id").range(from, from + PAYMENT_PAGE - 1),
    cl, ft,
  ]);
  type S = { id: string; student_code: string; full_name: string; class_id: string | null; class_name: string | null; class_name_bn: string | null;
    section: string | null; roll: number | null; guardian_name: string | null; guardian_phone: string | null; address: string | null;
    admitted_on: string; status: StudentStatus; status_reason: string | null; status_changed_at: string | null; admitted_this_month?: boolean };
  type A = { id: string; fee_type_id: string; name: string; name_bn: string | null; admission_only?: boolean; frequency: "monthly" | "one_time"; amount: string; start_month: string; end_month: string | null;
    is_active: boolean; ended_reason: Assignment["endedReason"] };
  type D = { period: string; name: string; name_bn: string | null; due: string; paid: string; outstanding: string };
  type H = { kind: HistoryRow["kind"]; from: string | null; from_bn: string | null; to: string | null; to_bn: string | null; month: string; reason: string | null; at: string };
  const p = must<{ student?: S; assignments?: A[]; history?: H[]; dues?: D[]; totals?: { due: string; paid: string }; this_month?: string } | null>(prof, "student_profile");
  if (!p?.student) return null;
  const s = p.student;
  const dues = (p.dues ?? []).map((d) => ({ period: d.period, name: d.name, nameBn: d.name_bn ?? null, due: money(d.due), paid: money(d.paid), outstanding: money(d.outstanding) }));
  type P = { id: string; receipt_no: string; amount: string; method: string; paid_at: string; status: PaymentRow["status"] };
  return {
    student: { id: s.id, code: s.student_code, name: s.full_name, classId: s.class_id, className: s.class_name, classNameBn: s.class_name_bn,
      section: s.section, roll: s.roll, guardianName: s.guardian_name, guardianPhone: s.guardian_phone, address: s.address,
      admittedOn: s.admitted_on, status: s.status, statusReason: s.status_reason, statusChangedAt: s.status_changed_at,
      admittedThisMonth: !!s.admitted_this_month },
    assignments: (p.assignments ?? []).map((a) => ({ id: a.id, feeTypeId: a.fee_type_id, name: a.name, nameBn: a.name_bn ?? null, admissionOnly: !!a.admission_only, frequency: a.frequency, amount: money(a.amount),
      start: a.start_month, end: a.end_month, active: a.is_active, endedReason: a.ended_reason })),
    history: (p.history ?? []).map((h) => ({ kind: h.kind, from: h.from, fromBn: h.from_bn, to: h.to, toBn: h.to_bn, month: h.month, reason: h.reason, at: h.at })),
    dues, thisMonth: p.this_month ?? "",
    // Totals are summed in SQL over every obligation (the month list itself is capped at 240 rows).
    totals: { due: money(p.totals?.due), paid: money(p.totals?.paid), outstanding: subMoney(p.totals?.due, p.totals?.paid) },
    payments: must<P[]>(pays, "payments").map((x) => ({ id: x.id, receipt: x.receipt_no, amount: money(x.amount), method: x.method, paidAt: x.paid_at, status: x.status })),
    paymentCount: pays.count ?? 0,
    classes: must<CL[]>(classes, "classes").map(toClass),
    feeTypes: must<FT[]>(fees, "fee_types").map(toFee),
  };
}

/** Assignment that applies in `month` (YYYY-MM-01), i.e. currently charged. */
export const isCurrent = (a: Assignment, month: string) => a.active && a.start <= month && (!a.end || a.end >= month);
/** Starts after `month` (scheduled: a class change or fee change from next month). */
export const isScheduled = (a: Assignment, month: string) => a.active && a.start > month;
