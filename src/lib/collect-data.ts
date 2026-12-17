import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { STUDENT_STATUSES, type StudentStatus } from "@/lib/validators/students";
import type { Frequency } from "@/lib/students-data";
import { signMedia } from "@/lib/media/sign";

// Collect page (5.3a/5.3b). Either one student of any status (collect_options: everything owed, totals — one query) or
// a server-side search of students who owe (student_list with p_dues_only — one paged query), active by default; the
// status filter also finds inactive / graduated students who still owe (5.3b). Never all students.

export const COLLECT_PAGE = 20;

const params = z.object({
  student: z.string().uuid().optional().catch(undefined),
  q: z.string().trim().max(60).optional().catch(undefined),
  status: z.enum([...STUDENT_STATUSES, "all"]).catch("active"),
  page: z.coerce.number().int().min(1).max(10000).catch(1),
});
export type CollectStatus = StudentStatus | "all";
export type CollectParams = { student: string | null; q: string | null; status: CollectStatus; page: number };
export function readCollectParams(raw: Record<string, string | undefined>): CollectParams {
  const p = params.parse(raw);
  return { student: p.student ?? null, q: p.q || null, status: p.status ?? "active", page: p.page };
}

export type CollectItem = { id: string; period: string; name: string; nameBn: string | null; frequency: Frequency;
  due: string; paid: string; waived: string; outstanding: string };
export type CollectOptions = {
  /** signed thumbnail URL or null */ photo: string | null;
  student: { id: string; code: string; name: string; status: StudentStatus; className: string | null; classNameBn: string | null; section: string | null; roll: number | null };
  totals: { due: string; paid: string; waived: string; outstanding: string };
  thisMonth: { month: string; state: "none" | "paid" | "part" | "due" };
  items: CollectItem[];
};
export type SearchRow = { id: string; code: string; name: string; classId: string | null; section: string | null; roll: number | null; outstanding: string;
  dueItems: number; oldestDue: string | null; status: StudentStatus; /** signed thumbnail URL or null */ photo: string | null };

type Raw = {
  student: { id: string; code: string; name: string; status: StudentStatus; class_name: string | null; class_name_bn: string | null; section: string | null; roll: number | null };
  totals: CollectOptions["totals"];
  this_month: { month: string; state: CollectOptions["thisMonth"]["state"] };
  items: { id: string; period: string; name: string; name_bn: string | null; frequency: Frequency; due: string; paid: string; waived: string; outstanding: string }[];
};

/** collect_options + the student's thumbnail path in one parallel wave (2 queries), then + 1 Storage call to sign the
 *  thumbnail when there is one. */
export async function loadCollectOptions(sb: SupabaseClient, student: string): Promise<CollectOptions | null> {
  const [{ data, error }, pic] = await Promise.all([
    sb.rpc("collect_options", { p_student: student }),
    sb.from("students").select("photo_thumb_path").eq("id", student).maybeSingle<{ photo_thumb_path: string | null }>(),
  ]);
  if (error) throw new Error(`collect_options: ${error.message}`);
  if (!data) return null;
  const r = data as Raw;
  const thumb = pic.data?.photo_thumb_path ?? null;
  const photo = thumb ? (await signMedia(sb, [thumb]))[thumb] ?? null : null;
  return {
    photo,
    student: { id: r.student.id, code: r.student.code, name: r.student.name, status: r.student.status, className: r.student.class_name,
      classNameBn: r.student.class_name_bn, section: r.student.section, roll: r.student.roll },
    totals: r.totals,
    thisMonth: { month: r.this_month.month, state: r.this_month.state ?? "none" },
    items: r.items.map((i) => ({ id: i.id, period: i.period, name: i.name, nameBn: i.name_bn, frequency: i.frequency,
      due: i.due, paid: i.paid, waived: i.waived, outstanding: i.outstanding })),
  };
}

/** Students who owe (of the chosen status; "all" = any), matching q (name / code / phone, trigram index); same order as
 *  the Students list. */
export async function searchDue(sb: SupabaseClient, inst: string, p: CollectParams): Promise<{ rows: SearchRow[]; total: number }> {
  const { data, error } = await sb.rpc("student_list", {
    p_class: null, p_section: null, p_status: p.status === "all" ? null : p.status, p_q: p.q, p_limit: COLLECT_PAGE, p_offset: (p.page - 1) * COLLECT_PAGE,
    p_inst: inst, p_dues_only: true,
  });
  if (error) throw new Error(`student_list: ${error.message}`);
  type LR = { id: string; student_code: string; full_name: string; class_id: string | null; section: string | null; roll: number | null; outstanding: string;
    due_items: number; oldest_due: string | null; status: StudentStatus; total: number; photo_thumb_path: string | null };
  const rows = (data ?? []) as LR[];
  const urls = await signMedia(sb, rows.map((r) => r.photo_thumb_path)); // + 1 Storage call, only when a row has a photo
  return {
    rows: rows.map((r) => ({ id: r.id, code: r.student_code, name: r.full_name, classId: r.class_id, section: r.section, roll: r.roll,
      outstanding: String(r.outstanding), dueItems: Number(r.due_items ?? 0), oldestDue: r.oldest_due, status: r.status,
      photo: r.photo_thumb_path ? urls[r.photo_thumb_path] ?? null : null })),
    total: Number(rows[0]?.total ?? 0),
  };
}
