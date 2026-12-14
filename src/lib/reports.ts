import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const REPORTS = ["monthly", "payments", "dues", "institutions"] as const;
export type ReportId = (typeof REPORTS)[number];
export type Column = { key: string; label: string; type: "text" | "money" | "date" };
export type ReportResult = { title: string; columns: Column[]; rows: Record<string, string | number | null>[]; note?: string };

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const paramsSchema = z.object({
  report: z.enum(REPORTS).default("monthly"),
  from: month.optional(), to: month.optional(),
  inst: z.string().uuid().optional().or(z.literal("")),
  format: z.enum(["csv", "xlsx"]).optional(),
});

export function dhakaMonth(offset = 0): string {
  const now = new Date(Date.now() + 6 * 3600_000); // Asia/Dhaka has no DST
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

export function resolveRange(p: { from?: string; to?: string }) {
  let from = p.from ?? dhakaMonth(-5), to = p.to ?? dhakaMonth(0);
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

type Q = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
async function all<T>(page: (a: number, b: number) => Q): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await page(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

type Row = Record<string, string | number | null>;

export async function monthlySeries(sb: SupabaseClient, from: string, to: string, inst?: string) {
  const rows = await all<{ month: string; collections: string; other_income: string; expenses: string }>((a, b) => {
    let q = sb.from("v_monthly_summary").select("month, collections, other_income, expenses").gte("month", `${from}-01`).lte("month", `${to}-01`).order("month");
    if (inst) q = q.eq("institution_id", inst);
    return q.range(a, b);
  });
  const map = new Map<string, { collections: number; other_income: number; expenses: number }>();
  for (let m = from; m <= to; m = nextMonth(m)) map.set(m, { collections: 0, other_income: 0, expenses: 0 });
  for (const r of rows) {
    const e = map.get(r.month.slice(0, 7));
    if (e) { e.collections += Number(r.collections); e.other_income += Number(r.other_income); e.expenses += Number(r.expenses); }
  }
  return [...map.entries()].map(([m, v]) => ({ month: m, ...v, net: v.collections + v.other_income - v.expenses }));
}

export async function institutionComparison(sb: SupabaseClient) {
  // PostgREST cannot embed through a view (no FK), so fetch both and merge here.
  const [fin, inst] = await Promise.all([
    sb.from("v_institution_financials").select("institution_id, collections, other_income, expenses, approved_remittance, pending_remittance, available"),
    sb.from("institutions").select("id, name, code"),
  ]);
  if (fin.error) throw new Error(fin.error.message);
  if (inst.error) throw new Error(inst.error.message);
  const byId = new Map((inst.data ?? []).map((i) => [i.id as string, i as { name: string; code: string }]));
  return (fin.data ?? []).map((r: Record<string, unknown>) => {
    const i = byId.get(r.institution_id as string);
    return { id: r.institution_id as string, name: i?.name ?? "—", code: i?.code ?? "", collections: Number(r.collections), other_income: Number(r.other_income), expenses: Number(r.expenses), approved: Number(r.approved_remittance), pending: Number(r.pending_remittance), available: Number(r.available) };
  }).sort((a, b) => b.collections - a.collections);
}

export async function runReport(sb: SupabaseClient, p: z.infer<typeof paramsSchema>, isSuper: boolean): Promise<ReportResult & { range: { from: string; to: string } }> {
  const range = resolveRange(p);
  const inst = p.inst || undefined;
  const start = `${range.from}-01T00:00:00+06:00`, end = `${nextMonth(range.to)}-01T00:00:00+06:00`;

  if (p.report === "monthly") {
    const s = await monthlySeries(sb, range.from, range.to, inst);
    return { range, title: "মাসিক আয়-ব্যয়", note: "মাস Asia/Dhaka সময় অনুযায়ী। বাতিল এন্ট্রি বাদ। Remittance আয়-ব্যয় নয়।",
      columns: [{ key: "month", label: "মাস", type: "text" }, { key: "collections", label: "ফি আদায়", type: "money" }, { key: "other_income", label: "অন্যান্য আয়", type: "money" }, { key: "expenses", label: "ব্যয়", type: "money" }, { key: "net", label: "নিট", type: "money" }],
      rows: s };
  }
  if (p.report === "payments") {
    const rows = await all<Record<string, unknown>>((a, b) => {
      let q = sb.from("payments").select("receipt_no, paid_at, amount, method, status, institutions(name), students(student_code, full_name)")
        .gte("paid_at", start).lt("paid_at", end).order("paid_at", { ascending: false });
      if (inst) q = q.eq("institution_id", inst);
      return q.range(a, b);
    });
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" });
    return { range, title: "আদায়ের তালিকা", note: "বাতিল (voided) পেমেন্টও দেখানো হয়, status কলামে চিহ্নিত।",
      columns: [{ key: "receipt_no", label: "Receipt", type: "text" }, { key: "date", label: "তারিখ", type: "date" }, ...(isSuper ? [{ key: "institution", label: "প্রতিষ্ঠান", type: "text" } as Column] : []),
        { key: "student_code", label: "Student ID", type: "text" }, { key: "student", label: "শিক্ষার্থী", type: "text" }, { key: "method", label: "মাধ্যম", type: "text" }, { key: "amount", label: "পরিমাণ", type: "money" }, { key: "status", label: "অবস্থা", type: "text" }],
      rows: rows.map((r) => ({ receipt_no: r.receipt_no as string, date: fmt.format(new Date(r.paid_at as string)), institution: (r.institutions as { name: string }).name,
        student_code: (r.students as { student_code: string }).student_code, student: (r.students as { full_name: string }).full_name,
        method: r.method as string, amount: Number(r.amount), status: r.status === "voided" ? "বাতিল" : "নিশ্চিত" })) };
  }
  if (p.report === "dues") {
    const rows = await all<Record<string, unknown>>((a, b) => {
      let q = sb.from("v_student_dues").select("outstanding, total_due, total_paid, oldest_unpaid_month, institutions:institution_id(name), students:student_id(student_code, full_name, classes(name))")
        .gt("outstanding", 0).order("outstanding", { ascending: false });
      if (inst) q = q.eq("institution_id", inst);
      return q.range(a, b);
    });
    return { range, title: "বকেয়া তালিকা", note: "বর্তমান অবস্থা। তারিখের সীমা এখানে প্রযোজ্য নয়।",
      columns: [...(isSuper ? [{ key: "institution", label: "প্রতিষ্ঠান", type: "text" } as Column] : []), { key: "student_code", label: "Student ID", type: "text" }, { key: "student", label: "শিক্ষার্থী", type: "text" }, { key: "class", label: "ক্লাস", type: "text" },
        { key: "total_due", label: "মোট প্রাপ্য", type: "money" }, { key: "total_paid", label: "পরিশোধিত", type: "money" }, { key: "outstanding", label: "বকেয়া", type: "money" }, { key: "oldest", label: "সবচেয়ে পুরনো বকেয়া মাস", type: "text" }],
      rows: rows.map((r) => {
        const s = r.students as { student_code: string; full_name: string; classes: { name: string } | null };
        return { institution: (r.institutions as { name: string }).name, student_code: s.student_code, student: s.full_name, class: s.classes?.name ?? "",
          total_due: Number(r.total_due), total_paid: Number(r.total_paid), outstanding: Number(r.outstanding), oldest: r.oldest_unpaid_month ? String(r.oldest_unpaid_month).slice(0, 7) : "" };
      }) };
  }
  // institutions (super admin only; RLS would return just one row for an admin anyway)
  const c = await institutionComparison(sb);
  return { range, title: "প্রতিষ্ঠান তুলনা", note: "সর্বমোট (আজ পর্যন্ত)।",
    columns: [{ key: "name", label: "প্রতিষ্ঠান", type: "text" }, { key: "code", label: "কোড", type: "text" }, { key: "collections", label: "ফি আদায়", type: "money" }, { key: "other_income", label: "অন্যান্য আয়", type: "money" }, { key: "expenses", label: "ব্যয়", type: "money" }, { key: "approved", label: "অনুমোদিত remittance", type: "money" }, { key: "pending", label: "Pending", type: "money" }, { key: "available", label: "Available", type: "money" }],
    rows: c as unknown as Row[] };
}
