import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import { dhakaMonth } from "@/lib/reports";
import type { EntryKind, PaidBy } from "@/lib/validators/finance";
import type { PaymentMethod } from "@/lib/payment-methods";

// Income & expenses (5.4). Both sides read the same three SQL functions (migration 027), so the Institution Admin's page
// and the Super Admin's Expenses tab show identical numbers: finance_summary (cards + month summary), finance_entries
// (one page with recorder names and the count), finance_categories (RLS: own institution / any for the Super Admin).
// Nothing is summed here (rule 12).

export const FINANCE_PAGE = 25;
const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);

const schema = z.object({
  type: z.enum(["all", "expense", "income"]).optional().catch(undefined),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().catch(undefined),
  cat: z.string().uuid().optional().catch(undefined),
  by: z.enum(["institution", "headquarters"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
});
export type FinanceTab = "all" | EntryKind;
export type FinanceParams = { type: FinanceTab; month: string; cat: string | null; by: PaidBy | null; page: number };

export function readFinanceParams(raw: Record<string, string | undefined>): FinanceParams {
  const p = schema.parse(raw);
  const now = dhakaMonth();
  // No future months; the month defaults to this one (Asia/Dhaka).
  const month = p.month && p.month <= now ? p.month : now;
  return { type: p.type ?? "all", month, cat: p.cat ?? null, by: p.by ?? null, page: p.page };
}

/** Query string for these params (defaults left out), for links, pagination and the CSV export. */
export function financeQuery(p: FinanceParams, over: Partial<Record<"type" | "month" | "cat" | "by" | "page", string | undefined>> = {}) {
  const base = { type: p.type === "all" ? undefined : p.type, month: p.month === dhakaMonth() ? undefined : p.month,
    cat: p.cat ?? undefined, by: p.by ?? undefined };
  return Object.fromEntries(Object.entries({ ...base, ...over }).filter((e): e is [string, string] => !!e[1]));
}

export type FinanceRow = {
  kind: EntryKind; id: string; date: string; categoryCode: string | null; categoryName: string | null; note: string | null;
  paidBy: PaidBy; method: PaymentMethod | null; amount: string; status: "confirmed" | "voided"; createdBy: string | null;
  recorder: string | null; createdAt: string; voidedAt: string | null; voidedBy: string | null; voidReason: string | null;
};
export type FinanceList = { rows: FinanceRow[]; total: number };

type Raw = { kind: EntryKind; id: string; entry_date: string; category_code: string | null; category_name: string | null; note: string | null;
  paid_by: PaidBy; method: PaymentMethod | null; amount: string; status: "confirmed" | "voided"; created_by: string | null; recorder_name: string | null;
  created_at: string; voided_at: string | null; voided_by_name: string | null; void_reason: string | null; total_count: number | string };

export function entriesArgs(p: FinanceParams, inst: string, limit: number, offset: number) {
  return { p_inst: inst, p_type: p.type, p_month: `${p.month}-01`, p_category: p.cat, p_paid_by: p.by, p_limit: limit, p_offset: offset };
}

export const toRow = (r: Raw): FinanceRow => ({
  kind: r.kind, id: r.id, date: String(r.entry_date).slice(0, 10), categoryCode: r.category_code, categoryName: r.category_name, note: r.note,
  paidBy: r.paid_by, method: r.method, amount: money(r.amount), status: r.status, createdBy: r.created_by, recorder: r.recorder_name,
  createdAt: r.created_at, voidedAt: r.voided_at, voidedBy: r.voided_by_name, voidReason: r.void_reason,
});

export async function loadFinanceEntries(sb: SupabaseClient, inst: string, p: FinanceParams): Promise<FinanceList> {
  const { data, error } = await sb.rpc("finance_entries", entriesArgs(p, inst, FINANCE_PAGE, (p.page - 1) * FINANCE_PAGE));
  if (error) throw new Error(`finance_entries: ${error.message}`);
  const rows = (data ?? []) as Raw[];
  return { rows: rows.map(toRow), total: Number(rows[0]?.total_count ?? 0) };
}
export type RawFinanceEntry = Raw;

export type FinanceSummary = {
  month: string; collections: string; otherIncome: string; expenses: string; available: string; pending: string; cap: string; approved: string; hqTotal: string; ownerNet: string;
  monthInstitution: string; monthInstitutionCount: number; monthHq: string; monthHqCount: number; monthTotal: string;
  monthIncome: string; monthIncomeCount: number;
};

export async function loadFinanceSummary(sb: SupabaseClient, inst: string, month: string): Promise<FinanceSummary> {
  const { data, error } = await sb.rpc("finance_summary", { p_inst: inst, p_month: `${month}-01` });
  if (error) throw new Error(`finance_summary: ${error.message}`);
  const s = (data ?? {}) as Record<string, unknown>;
  return {
    month: String(s.month ?? month), collections: money(s.collections), otherIncome: money(s.other_income), expenses: money(s.expenses),
    available: money(s.available), pending: money(s.pending), cap: money(s.cap), approved: money(s.approved),
    hqTotal: money(s.hq_total), ownerNet: money(s.owner_net), monthInstitution: money(s.month_institution),
    monthInstitutionCount: Number(s.month_institution_count ?? 0), monthHq: money(s.month_hq), monthHqCount: Number(s.month_hq_count ?? 0),
    monthTotal: money(s.month_total), monthIncome: money(s.month_income), monthIncomeCount: Number(s.month_income_count ?? 0),
  };
}

export type FinanceCategory = { id: string; kind: EntryKind; code: string | null; name: string | null; active: boolean };

/** Every category of the institution (active and not): a few dozen rows at most. */
export async function loadCategories(sb: SupabaseClient, inst: string): Promise<FinanceCategory[]> {
  const { data, error } = await sb.from("finance_categories").select("id, kind, code, name, active")
    .eq("institution_id", inst).order("kind").order("sort_order").order("name").limit(300);
  if (error) throw new Error(`finance_categories: ${error.message}`);
  return (data ?? []) as FinanceCategory[];
}
