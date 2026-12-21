import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import type { StudentStatus } from "@/lib/validators/students";
import { signMedia } from "@/lib/media/sign";

// Students list and profile (migration 020). Every list is one page from SQL (rule 12): the list, its total and each
// row's dues come from student_list() in one query; counts and class cards from student_overview(). 035 (6e): rows carry
// the Student ID; section and roll are no longer shown or filtered. The institution id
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
  status: z.enum(["active", "inactive", "graduated", "all"]).optional().catch(undefined),
  dues: z.literal("1").optional().catch(undefined),
  page: int.min(1).max(100000).catch(1),
});
export type ListParams = { q: string | null; classId: string | null; status: StudentStatus | "all"; duesOnly: boolean; page: number };
export function readListParams(raw: Record<string, string | undefined>): ListParams {
  const p = listSchema.parse(raw);
  return { q: p.q || null, classId: p.class ?? null, status: p.status ?? "active", duesOnly: p.dues === "1", page: p.page };
}

export type ClassOption = { id: string; name: string; name_bn: string | null; fees: { feeTypeId: string; amount: string }[] };
export type FeeOption = { id: string; name: string; nameBn: string | null; frequency: "monthly" | "one_time"; amount: string; admissionOnly: boolean };
export type StudentRow = {
  id: string; /** Student ID, 8 digits (035). */ studentNo: string; /** Old number, optional. */ code: string | null;
  name: string; classId: string | null; fatherName: string | null; studentPhone: string | null;
  guardianPhone: string | null; status: StudentStatus; outstanding: string;
  dueItems: number; oldestDue: string | null; lastPaidAt: string | null;
  /** Storage path of the 96 px thumbnail (030), or null. */ thumbPath: string | null;
  /** Signed URL of that thumbnail (15 min), or null: the initials avatar shows. */ photo: string | null;
};
/** One card of "Students by class": active students and what they (all statuses) still owe. */
export type ClassCard = { id: string; name: string; name_bn: string | null; active: number; due: string };
export type StudentList = {
  rows: StudentRow[]; total: number; counts: Record<StudentStatus, number>;
  classCards: ClassCard[]; totalDue: string; studentsWithDue: number;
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
/** The Super Admin can read every institution, so the institution is filtered here (archived classes too: old rows name them). */
const readOnlyClasses = (sb: SupabaseClient, inst: string) =>
  sb.from("classes").select("id, name, name_bn").eq("institution_id", inst).order("sort_order").order("name").limit(300);
const toFee = (f: FT): FeeOption => ({ id: f.id, name: f.name, nameBn: f.name_bn, frequency: f.frequency, amount: money(f.default_amount), admissionOnly: !!f.admission_only });

/** 4 queries in one parallel wave: the page (SQL dues per row), the overview (counts, class cards, total due), options.
 *  `readOnly` (the Super Admin's view of one institution): 3 — every class of that institution (names only), no fee types.
 *  Then + 1 Storage call that signs every thumbnail on the page at once (skipped when no row has a photo). `readOnly`
 *  leaves the signing to the page, which signs the thumbnails together with the institution logo (one call). */
export async function loadStudentList(sb: SupabaseClient, inst: string, p: ListParams, readOnly = false): Promise<StudentList> {
  const [cl, ft] = readOnly ? [readOnlyClasses(sb, inst), null] : optionQueries(sb);
  const [list, filters, classes, fees] = await Promise.all([
    sb.rpc("student_list", {
      p_class: p.classId, p_status: p.status === "all" ? null : p.status, p_q: p.q,
      p_limit: STUDENT_PAGE, p_offset: (p.page - 1) * STUDENT_PAGE, p_inst: inst, p_dues_only: p.duesOnly,
    }),
    sb.rpc("student_overview", { p_inst: inst }),
    cl, ft,
  ]);
  type LR = { id: string; student_no: string; student_code: string | null; full_name: string; class_id: string | null;
    father_name: string | null; student_phone: string | null; guardian_phone: string | null; status: StudentStatus; outstanding: string;
    due_items: number; oldest_due: string | null; last_paid_at: string | null; total: number; photo_thumb_path: string | null };
  const rows = must<LR[]>(list, "student_list");
  const urls = readOnly ? {} : await signMedia(sb, rows.map((r) => r.photo_thumb_path));
  const f = must<{ counts?: Partial<Record<StudentStatus, number>>; total_due?: string; students_with_due?: number;
    classes?: { id: string; name: string; name_bn: string | null; active: number; due: string }[] }>(filters, "student_overview");
  return {
    rows: rows.map((r) => ({ id: r.id, studentNo: r.student_no, code: r.student_code, name: r.full_name, classId: r.class_id,
      fatherName: r.father_name, studentPhone: r.student_phone, guardianPhone: r.guardian_phone, status: r.status, outstanding: money(r.outstanding),
      dueItems: Number(r.due_items ?? 0), oldestDue: r.oldest_due, lastPaidAt: r.last_paid_at,
      thumbPath: r.photo_thumb_path ?? null, photo: r.photo_thumb_path ? urls[r.photo_thumb_path] ?? null : null })),
    total: Number(rows[0]?.total ?? 0),
    counts: { active: Number(f.counts?.active ?? 0), inactive: Number(f.counts?.inactive ?? 0), graduated: Number(f.counts?.graduated ?? 0) },
    classCards: (f.classes ?? []).map((c) => ({ id: c.id, name: c.name, name_bn: c.name_bn, active: Number(c.active), due: money(c.due) })),
    totalDue: money(f.total_due), studentsWithDue: Number(f.students_with_due ?? 0),
    classes: must<CL[]>(classes as { data: CL[] | null; error: { message: string } | null }, "classes").map(toClass),
    feeTypes: fees ? must<FT[]>(fees, "fee_types").map(toFee) : [],
  };
}

export type Frequency = "monthly" | "one_time" | "opening_balance";
export type Assignment = {
  id: string; feeTypeId: string; name: string; nameBn: string | null; frequency: Frequency; amount: string; admissionOnly: boolean;
  start: string; end: string | null; active: boolean; endedReason: "status" | "class_change" | "fee_change" | null;
};
/** One charged month/item (newest 240): paid / waived / outstanding and the last receipt that paid it. */
export type DueRow = {
  id: string; period: string; feeTypeId: string; name: string; nameBn: string | null; frequency: Frequency;
  due: string; paid: string; waived: string; outstanding: string; receipt: string | null; receiptId: string | null; paidAt: string | null;
};
/** What is owed per category (SQL): count, first and last month, total. */
export type DueSummary = { feeTypeId: string; name: string; nameBn: string | null; frequency: Frequency; count: number; first: string; last: string; total: string };
export type DueItem = { id: string; period: string; name: string; nameBn: string | null; frequency: Frequency; outstanding: string; part: boolean };
export type HistoryRow = { kind: "admission" | "change" | "promotion"; from: string | null; fromBn: string | null; to: string | null; toBn: string | null; month: string; reason: string | null; at: string };
export type PaymentFor = { name: string; nameBn: string | null; frequency: Frequency; first: string; last: string; count: number };
export type PaymentRow = { id: string; receipt: string; amount: string; method: string; paidAt: string; status: "confirmed" | "voided"; voidReason: string | null; items: PaymentFor[] };
export type StudentProfile = {
  student: {
    id: string; studentNo: string; code: string | null; name: string; classId: string | null; className: string | null; classNameBn: string | null;
    fatherName: string | null; motherName: string | null; studentPhone: string | null;
    /** Old data only (no longer asked for): shown when present. */ guardianName: string | null; guardianPhone: string | null; address: string | null; admittedOn: string; status: StudentStatus;
    /** Storage path of the 512 px photo (migration 030); signed by the page, never public. */ photoPath: string | null;
    statusReason: string | null; statusChangedAt: string | null;
    /** Admission date is in this month (Asia/Dhaka): admission-only fees can be added by hand. */ admittedThisMonth: boolean;
    admissionMonth: string;
  };
  assignments: Assignment[]; history: HistoryRow[]; dues: DueRow[]; thisMonth: string;
  /** All summed in SQL over every obligation. `items` = obligations still owed; `oldest` = oldest month owed. */
  totals: { due: string; paid: string; waived: string; outstanding: string; items: number; oldest: string | null; first: string | null };
  dueSummary: DueSummary[]; dueItems: DueItem[];
  lastPayment: { id: string; receipt: string; amount: string; paidAt: string; method: string } | null;
  payments: PaymentRow[]; paymentCount: number;
  classes: ClassOption[]; feeTypes: FeeOption[];
};

/** 4 queries in one parallel wave (profile, one page of payments with what they paid for, class and fee options). Null when not visible.
 *  `readOnly` (the Super Admin): 2 — no options (no dialogs), and null unless the student belongs to `inst`. */
export async function loadStudentProfile(sb: SupabaseClient, inst: string, id: string, paymentPage: number, readOnly = false): Promise<StudentProfile | null> {
  const [cl, ft] = readOnly ? [null, null] : optionQueries(sb);
  const from = (paymentPage - 1) * PAYMENT_PAGE;
  const [prof, pays, classes, fees] = await Promise.all([
    sb.rpc("student_profile", { p_id: id }),
    sb.rpc("student_payments", { p_id: id, p_limit: PAYMENT_PAGE, p_offset: from }),
    cl, ft,
  ]);
  type S = { id: string; student_no: string; student_code: string | null; full_name: string; class_id: string | null; class_name: string | null;
    class_name_bn: string | null; father_name: string | null; mother_name: string | null; student_phone: string | null; guardian_name: string | null; guardian_phone: string | null; address: string | null; photo_path?: string | null;
    admitted_on: string; status: StudentStatus; status_reason: string | null; status_changed_at: string | null; admitted_this_month?: boolean;
    admission_month?: string; institution_id: string };
  type A = { id: string; fee_type_id: string; name: string; name_bn: string | null; admission_only?: boolean; frequency: Frequency; amount: string; start_month: string; end_month: string | null;
    is_active: boolean; ended_reason: Assignment["endedReason"] };
  type D = { id: string; period: string; fee_type_id: string; name: string; name_bn: string | null; frequency: Frequency; due: string; paid: string;
    waived: string; outstanding: string; receipt: string | null; receipt_id: string | null; paid_at: string | null };
  type T = { due: string; paid: string; waived: string; outstanding: string; items: number; oldest: string | null; first: string | null };
  type G = { fee_type_id: string; name: string; name_bn: string | null; frequency: Frequency; count: number; first: string; last: string; total: string };
  type I = { id: string; period: string; name: string; name_bn: string | null; frequency: Frequency; outstanding: string; part: boolean };
  type L = { id: string; receipt: string; amount: string; paid_at: string; method: string };
  type H = { kind: HistoryRow["kind"]; from: string | null; from_bn: string | null; to: string | null; to_bn: string | null; month: string; reason: string | null; at: string };
  const p = must<{ student?: S; assignments?: A[]; history?: H[]; dues?: D[]; totals?: T; due_summary?: G[]; due_items?: I[];
    last_payment?: L | null; this_month?: string } | null>(prof, "student_profile");
  if (!p?.student) return null;
  const s = p.student;
  if (readOnly && s.institution_id !== inst) return null;
  const dues: DueRow[] = (p.dues ?? []).map((d) => ({ id: d.id, period: d.period, feeTypeId: d.fee_type_id, name: d.name, nameBn: d.name_bn ?? null,
    frequency: d.frequency, due: money(d.due), paid: money(d.paid), waived: money(d.waived), outstanding: money(d.outstanding),
    receipt: d.receipt, receiptId: d.receipt_id, paidAt: d.paid_at }));
  type P = { id: string; receipt: string; amount: string; method: string; paid_at: string; status: PaymentRow["status"]; void_reason: string | null;
    items: { name: string; name_bn: string | null; frequency: Frequency; first: string; last: string; count: number }[] | null };
  const pg = must<{ total?: number; rows?: P[] } | null>(pays, "student_payments");
  const t = p.totals;
  const lp = p.last_payment;
  return {
    student: { id: s.id, studentNo: s.student_no, code: s.student_code, name: s.full_name, classId: s.class_id, className: s.class_name,
      classNameBn: s.class_name_bn, fatherName: s.father_name, motherName: s.mother_name, studentPhone: s.student_phone, guardianName: s.guardian_name, guardianPhone: s.guardian_phone, address: s.address, photoPath: s.photo_path ?? null,
      admittedOn: s.admitted_on, status: s.status, statusReason: s.status_reason, statusChangedAt: s.status_changed_at,
      admittedThisMonth: !!s.admitted_this_month, admissionMonth: s.admission_month ?? `${s.admitted_on.slice(0, 7)}-01` },
    assignments: (p.assignments ?? []).map((a) => ({ id: a.id, feeTypeId: a.fee_type_id, name: a.name, nameBn: a.name_bn ?? null, admissionOnly: !!a.admission_only, frequency: a.frequency, amount: money(a.amount),
      start: a.start_month, end: a.end_month, active: a.is_active, endedReason: a.ended_reason })),
    history: (p.history ?? []).map((h) => ({ kind: h.kind, from: h.from, fromBn: h.from_bn, to: h.to, toBn: h.to_bn, month: h.month, reason: h.reason, at: h.at })),
    dues, thisMonth: p.this_month ?? "",
    // Totals are summed in SQL over every obligation (the month list itself is capped at 240 rows).
    totals: { due: money(t?.due), paid: money(t?.paid), waived: money(t?.waived), outstanding: money(t?.outstanding),
      items: Number(t?.items ?? 0), oldest: t?.oldest ?? null, first: t?.first ?? null },
    dueSummary: (p.due_summary ?? []).map((g) => ({ feeTypeId: g.fee_type_id, name: g.name, nameBn: g.name_bn, frequency: g.frequency,
      count: Number(g.count), first: g.first, last: g.last, total: money(g.total) })),
    dueItems: (p.due_items ?? []).map((i) => ({ id: i.id, period: i.period, name: i.name, nameBn: i.name_bn, frequency: i.frequency,
      outstanding: money(i.outstanding), part: !!i.part })),
    lastPayment: lp ? { id: lp.id, receipt: lp.receipt, amount: money(lp.amount), paidAt: lp.paid_at, method: lp.method } : null,
    payments: (pg?.rows ?? []).map((x) => ({ id: x.id, receipt: x.receipt, amount: money(x.amount), method: x.method, paidAt: x.paid_at, status: x.status,
      voidReason: x.void_reason, items: (x.items ?? []).map((i) => ({ name: i.name, nameBn: i.name_bn, frequency: i.frequency, first: i.first, last: i.last, count: Number(i.count) })) })),
    paymentCount: Number(pg?.total ?? 0),
    classes: classes ? must<CL[]>(classes, "classes").map(toClass) : [],
    feeTypes: fees ? must<FT[]>(fees, "fee_types").map(toFee) : [],
  };
}

/** Assignment that applies in `month` (YYYY-MM-01), i.e. currently charged. */
export const isCurrent = (a: Assignment, month: string) => a.active && a.start <= month && (!a.end || a.end >= month);
/** Starts after `month` (scheduled: a class change or fee change from next month). */
export const isScheduled = (a: Assignment, month: string) => a.active && a.start > month;

/** Classes of one institution with active students and what they owe (student_overview, one query; the Super Admin's
 *  Classes tab). Same numbers as the class cards of the Students page. */
export async function loadClassOverview(sb: SupabaseClient, inst: string)
  : Promise<{ classes: ClassCard[]; totalDue: string; studentsWithDue: number; active: number }> {
  const f = must<{ counts?: Partial<Record<StudentStatus, number>>; total_due?: string; students_with_due?: number;
    classes?: { id: string; name: string; name_bn: string | null; active: number; due: string }[] }>(
    await sb.rpc("student_overview", { p_inst: inst }), "student_overview");
  return {
    classes: (f.classes ?? []).map((c) => ({ id: c.id, name: c.name, name_bn: c.name_bn, active: Number(c.active), due: money(c.due) })),
    totalDue: money(f.total_due), studentsWithDue: Number(f.students_with_due ?? 0), active: Number(f.counts?.active ?? 0),
  };
}
