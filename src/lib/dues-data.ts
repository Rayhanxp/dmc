import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sumMoney } from "@/lib/money";
import { STUDENT_STATUSES, type StudentStatus } from "@/lib/validators/students";

// Student dues (`/dues`, 5.3b). One page of students who owe from dues_list (migration 024): the rows, the count, the
// total owed and the oldest month for the whole filter come from SQL in one query (window functions) — never summed
// here (rule 12). The institution id comes from the session and is passed explicitly; RLS still decides. The same
// reader serves the Super Admin's read-only view later (5.3c) with another institution id.

export const DUES_PAGE = 50;
const money = (v: unknown) => sumMoney([v as string | number | null | undefined]);

const schema = z.object({
  class: z.string().uuid().optional().catch(undefined),
  section: z.string().trim().max(20).optional().catch(undefined),
  status: z.enum([...STUDENT_STATUSES, "all"]).optional().catch(undefined),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().catch(undefined),
  sort: z.enum(["amount", "oldest"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).catch(1),
});
export type DuesSort = "amount" | "oldest";
export type DuesParams = { classId: string | null; section: string | null; status: StudentStatus | "all"; month: string | null; sort: DuesSort; page: number };
export function readDuesParams(raw: Record<string, string | undefined>): DuesParams {
  const p = schema.parse(raw);
  return { classId: p.class ?? null, section: p.section || null, status: p.status ?? "all", month: p.month ?? null, sort: p.sort ?? "amount", page: p.page };
}
/** The query string for these params (defaults left out), for links, pagination and the CSV export. */
export function duesQuery(p: DuesParams, over: Partial<Record<"class" | "section" | "status" | "month" | "sort" | "page", string | undefined>> = {}) {
  const base = { class: p.classId ?? undefined, section: p.section ?? undefined, status: p.status === "all" ? undefined : p.status,
    month: p.month ?? undefined, sort: p.sort === "amount" ? undefined : p.sort };
  return Object.fromEntries(Object.entries({ ...base, ...over }).filter((e): e is [string, string] => !!e[1]));
}

export type DuesRow = {
  id: string; code: string; name: string; classId: string | null; section: string | null; roll: number | null;
  guardianName: string | null; guardianPhone: string | null; status: StudentStatus; outstanding: string; dueItems: number;
  oldestDue: string | null; lastPaidAt: string | null;
};
export type DuesList = { rows: DuesRow[]; total: number; totalDue: string; oldest: string | null };

export type RawDues = { id: string; student_code: string; full_name: string; class_id: string | null; section: string | null; roll: number | null;
  guardian_name: string | null; guardian_phone: string | null; status: StudentStatus; outstanding: string; due_items: number;
  oldest_due: string | null; last_paid_at: string | null; total: number; total_due: string; oldest_all: string | null };

export function duesArgs(p: DuesParams, inst: string, limit: number, offset: number) {
  return { p_class: p.classId, p_section: p.section, p_status: p.status === "all" ? null : p.status, p_month: p.month ? `${p.month}-01` : null,
    p_sort: p.sort, p_limit: limit, p_offset: offset, p_inst: inst };
}

/** dues_export: the same filters and order, every row in one call (the CSV). */
export function duesExportArgs(p: DuesParams, inst: string, max: number) {
  const { p_class, p_section, p_status, p_month, p_sort } = duesArgs(p, inst, 1, 0);
  return { p_class, p_section, p_status, p_month, p_sort, p_inst: inst, p_max: max };
}

export async function loadDues(sb: SupabaseClient, inst: string, p: DuesParams): Promise<DuesList> {
  const { data, error } = await sb.rpc("dues_list", duesArgs(p, inst, DUES_PAGE, (p.page - 1) * DUES_PAGE));
  if (error) throw new Error(`dues_list: ${error.message}`);
  const rows = (data ?? []) as RawDues[];
  return {
    rows: rows.map((r) => ({ id: r.id, code: r.student_code, name: r.full_name, classId: r.class_id, section: r.section, roll: r.roll,
      guardianName: r.guardian_name, guardianPhone: r.guardian_phone, status: r.status, outstanding: money(r.outstanding),
      dueItems: Number(r.due_items ?? 0), oldestDue: r.oldest_due, lastPaidAt: r.last_paid_at })),
    total: Number(rows[0]?.total ?? 0),
    totalDue: money(rows[0]?.total_due ?? 0),
    oldest: rows[0]?.oldest_all ?? null,
  };
}
