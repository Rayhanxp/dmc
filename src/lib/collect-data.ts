import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StudentStatus } from "@/lib/validators/students";
import type { Frequency } from "@/lib/students-data";

// Collect page (5.3a). Either one student (collect_options: everything owed, totals — one query) or a server-side
// search of active students who owe (student_list with p_dues_only — one paged query). Never all students.

export const COLLECT_PAGE = 20;

const params = z.object({
  student: z.string().uuid().optional().catch(undefined),
  q: z.string().trim().max(60).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10000).catch(1),
});
export type CollectParams = { student: string | null; q: string | null; page: number };
export function readCollectParams(raw: Record<string, string | undefined>): CollectParams {
  const p = params.parse(raw);
  return { student: p.student ?? null, q: p.q || null, page: p.page };
}

export type CollectItem = { id: string; period: string; name: string; nameBn: string | null; frequency: Frequency;
  due: string; paid: string; waived: string; outstanding: string };
export type CollectOptions = {
  student: { id: string; code: string; name: string; status: StudentStatus; className: string | null; classNameBn: string | null; section: string | null; roll: number | null };
  totals: { due: string; paid: string; waived: string; outstanding: string };
  thisMonth: { month: string; state: "none" | "paid" | "part" | "due" };
  items: CollectItem[];
};
export type SearchRow = { id: string; code: string; name: string; classId: string | null; section: string | null; roll: number | null; outstanding: string;
  dueItems: number; oldestDue: string | null };

type Raw = {
  student: { id: string; code: string; name: string; status: StudentStatus; class_name: string | null; class_name_bn: string | null; section: string | null; roll: number | null };
  totals: CollectOptions["totals"];
  this_month: { month: string; state: CollectOptions["thisMonth"]["state"] };
  items: { id: string; period: string; name: string; name_bn: string | null; frequency: Frequency; due: string; paid: string; waived: string; outstanding: string }[];
};

export async function loadCollectOptions(sb: SupabaseClient, student: string): Promise<CollectOptions | null> {
  const { data, error } = await sb.rpc("collect_options", { p_student: student });
  if (error) throw new Error(`collect_options: ${error.message}`);
  if (!data) return null;
  const r = data as Raw;
  return {
    student: { id: r.student.id, code: r.student.code, name: r.student.name, status: r.student.status, className: r.student.class_name,
      classNameBn: r.student.class_name_bn, section: r.student.section, roll: r.student.roll },
    totals: r.totals,
    thisMonth: { month: r.this_month.month, state: r.this_month.state ?? "none" },
    items: r.items.map((i) => ({ id: i.id, period: i.period, name: i.name, nameBn: i.name_bn, frequency: i.frequency,
      due: i.due, paid: i.paid, waived: i.waived, outstanding: i.outstanding })),
  };
}

/** Active students who owe, matching q (name / code / phone, trigram index); same order as the Students list. */
export async function searchDue(sb: SupabaseClient, inst: string, p: CollectParams): Promise<{ rows: SearchRow[]; total: number }> {
  const { data, error } = await sb.rpc("student_list", {
    p_class: null, p_section: null, p_status: "active", p_q: p.q, p_limit: COLLECT_PAGE, p_offset: (p.page - 1) * COLLECT_PAGE,
    p_inst: inst, p_dues_only: true,
  });
  if (error) throw new Error(`student_list: ${error.message}`);
  type LR = { id: string; student_code: string; full_name: string; class_id: string | null; section: string | null; roll: number | null; outstanding: string;
    due_items: number; oldest_due: string | null; total: number };
  const rows = (data ?? []) as LR[];
  return {
    rows: rows.map((r) => ({ id: r.id, code: r.student_code, name: r.full_name, classId: r.class_id, section: r.section, roll: r.roll,
      outstanding: String(r.outstanding), dueItems: Number(r.due_items ?? 0), oldestDue: r.oldest_due })),
    total: Number(rows[0]?.total ?? 0),
  };
}
