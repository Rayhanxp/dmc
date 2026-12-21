import "server-only";
import { formatStudentNo } from "@/lib/student-no";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";

// The Institution Admin dashboard (5.5): one call to dashboard_data (migration 029). Every total is computed in SQL;
// money stays an exact NUMERIC string. A failed call throws (the page shows the error, never zeros).

const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);
const count = (v: unknown) => Number(v ?? 0);

export type DashClass = { id: string; name: string; name_bn: string | null; active: number; owing: number; due: string };
export type DashTop = { id: string; /** formatted student ID (035) */ code: string; name: string; class: string | null; class_bn: string | null;
  status: string; oldest: string | null; due: string };
export type DashPayment = { id: string; receipt: string; paidAt: string; amount: string; method: string; studentId: string;
  name: string; /** formatted student ID (035) */ code: string; class: string | null };
export type DashExpense = { id: string; date: string; amount: string; categoryCode: string | null; categoryName: string | null;
  note: string | null; paidBy: "institution" | "headquarters"; recorder: string | null };
export type DashRemittance = { id: string; psNo: string | null; amount: string; status: "pending" | "approved" | "rejected" | "reversed";
  submittedAt: string; method: string | null };

export type DashboardData = {
  today: string;
  institution: { name: string; name_bn: string | null; code: string };
  collections: { today: string; todayCount: number; month: string; monthCount: number; prevSameDays: string; changePct: number | null };
  dues: { total: string; students: number; noClass: string };
  classes: DashClass[];
  top: DashTop[];
  payments: DashPayment[];
  expenses: DashExpense[];
  remittances: DashRemittance[];
  finance: { available: string; pending: string; cap: string; pendingCount: number; pendingSince: string | null };
};

type Raw = {
  today: string; institution: { name: string; name_bn: string | null; code: string } | null;
  collections: Record<string, unknown> | null; dues: Record<string, unknown> | null; finance: Record<string, unknown> | null;
  classes: (Record<string, unknown>)[] | null; top: (Record<string, unknown>)[] | null; payments: (Record<string, unknown>)[] | null;
  expenses: (Record<string, unknown>)[] | null; remittances: (Record<string, unknown>)[] | null;
};

/** Raw jsonb (as SQL returns it) → DashboardData. Exported for the dev sample page. */
export function toDashboard(r: Raw): DashboardData {
  const c = r.collections ?? {}, d = r.dues ?? {}, f = r.finance ?? {};
  const s = (v: unknown) => (v == null ? null : String(v));
  return {
    today: r.today,
    institution: r.institution ?? { name: "", name_bn: null, code: "" },
    collections: { today: money(c.today), todayCount: count(c.today_count), month: money(c.month), monthCount: count(c.month_count),
      prevSameDays: money(c.prev_same_days), changePct: c.change_pct == null ? null : Number(c.change_pct) },
    dues: { total: money(d.total), students: count(d.students), noClass: money(d.no_class) },
    classes: (r.classes ?? []).map((x) => ({ id: String(x.id), name: String(x.name), name_bn: s(x.name_bn), active: count(x.active),
      owing: count(x.owing), due: money(x.due) })),
    top: (r.top ?? []).map((x) => ({ id: String(x.id), code: formatStudentNo(String(x.student_no ?? "")), name: String(x.name), class: s(x.class),
      class_bn: s(x.class_bn), status: String(x.status), oldest: s(x.oldest), due: money(x.due) })),
    payments: (r.payments ?? []).map((x) => ({ id: String(x.id), receipt: String(x.receipt), paidAt: String(x.paid_at), amount: money(x.amount),
      method: String(x.method), studentId: String(x.student_id), name: String(x.name), code: formatStudentNo(String(x.student_no ?? "")), class: s(x.class) })),
    expenses: (r.expenses ?? []).map((x) => ({ id: String(x.id), date: String(x.date), amount: money(x.amount), categoryCode: s(x.category_code),
      categoryName: s(x.category_name), note: s(x.note), paidBy: x.paid_by === "headquarters" ? "headquarters" : "institution", recorder: s(x.recorder) })),
    remittances: (r.remittances ?? []).map((x) => ({ id: String(x.id), psNo: s(x.ps_no), amount: money(x.amount),
      status: x.status as DashRemittance["status"], submittedAt: String(x.submitted_at), method: s(x.method) })),
    finance: { available: money(f.available), pending: money(f.pending), cap: money(f.cap), pendingCount: count(f.pending_count),
      pendingSince: s(f.pending_since) },
  };
}

export async function loadDashboard(sb: SupabaseClient): Promise<DashboardData> {
  const r = await sb.rpc("dashboard_data");
  if (r.error) throw new Error(`dashboard_data: ${r.error.message}`);
  if (!r.data) throw new Error("dashboard_data: empty");
  return toDashboard(r.data as Raw);
}

/** Greeting by the Asia/Dhaka hour: before 12 morning, before 17 afternoon, otherwise evening. */
export function dhakaGreeting(now = new Date()): "morning" | "afternoon" | "evening" {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", hourCycle: "h23" }).format(now));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}
