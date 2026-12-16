"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import type { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { classWaiverConfirmSchema, classWaiverSchema, openingConfirmSchema, openingRowsSchema } from "@/lib/validators/dues";
import type { StudentStatus } from "@/lib/validators/students";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { formatBDTFixed } from "@/lib/money";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

// Bulk dues work (migration 024): a class-wide waiver and many "Previous balance" entries at once. Each is a preview
// (reads only) and a confirm that repeats the preview's total and a request id: SQL refuses a confirm whose total no
// longer matches (preview_changed) and returns the stored result for a repeated request id, so a double click or a
// retry never writes twice. Institution Admin only (the functions refuse anyone else too).

/** `stale`: what is owed changed since the preview — preview again (new request id). */
export type DuesResult = ActionResult & { fields?: Record<string, Msg>; stale?: boolean };

const refresh = () => { for (const p of ["/dues", "/students", "/collect", "/audit"]) revalidatePath(p); };

async function dbError(error: { code?: string; message: string }, op: string): Promise<DuesResult> {
  const t = branded(await getTranslations("dues.errors"));
  const m = error.message;
  const field = (f: string, key: Parameters<typeof t>[0]): DuesResult => ({ error: t("fix"), fields: { [f]: t(key) } });
  if (/reason_too_short|invalid_reason/.test(m)) return field("reason", "reason");
  if (/note_required|invalid_note/.test(m)) return field("note", "note");
  if (/invalid_range/.test(m)) return field("to", "range");
  if (/invalid_month/.test(m)) return field("from", "month");
  if (/class_not_found/.test(m)) return field("classId", "class");
  if (/fee_not_found/.test(m)) return field("feeTypeId", "fee");
  if (/preview_changed/.test(m)) return { error: t("changed"), stale: true };
  if (/nothing_to_waive/.test(m)) return { error: t("nothingToWaive"), stale: true };
  const map: [RegExp, Parameters<typeof t>[0]][] = [
    [/too_many_items/, "tooManyItems"],
    [/rows_invalid/, "rowsInvalid"], [/too_many_rows/, "tooManyRows"], [/no_rows/, "noRows"], [/invalid_request/, "failed"],
  ];
  for (const [re, key] of map) if (re.test(m)) return { error: t(key) };
  if (error.code === "42501" || /forbidden/.test(m)) return { error: t("forbidden") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("failed") };
}

async function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): Promise<{ data: z.infer<S> } | { fail: DuesResult }> {
  const p = schema.safeParse(input);
  if (p.success) return { data: p.data };
  const fields = await zodFieldMessages(p.error);
  return { fail: { error: Object.keys(fields).length ? branded(await getTranslations("dues.errors"))("fix") : await zodMessage(p.error), fields } };
}

// ───────────────────────── class-wide waiver ─────────────────────────

export type ClassWaiverPreview = {
  className: string; fee: string; from: string; to: string; section: string | null;
  students: number; months: number; items: number; total: string; partPaid: number; skippedPaid: number;
  rows: { id: string; code: string; name: string; roll: number | null; section: string | null; status: StudentStatus; months: number; amount: string }[];
  rowsMore: boolean;
};
type ClassWaiverInput = { classId: string; section?: string; feeTypeId: string; from: string; to: string };

export async function previewClassWaiver(input: ClassWaiverInput): Promise<DuesResult & { preview?: ClassWaiverPreview }> {
  await requireRole("institution_admin");
  const p = await parse(classWaiverSchema, input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("preview_class_waiver", {
    p_class: p.data.classId, p_section: p.data.section, p_fee: p.data.feeTypeId, p_from: `${p.data.from}-01`, p_to: `${p.data.to}-01`,
  });
  if (error) return dbError(error, "preview_class_waiver");
  type R = { class: string; fee: string; from: string; to: string; section: string | null; students: number; months: number; items: number;
    total: string; part_paid: number; skipped_paid: number; rows_more: boolean;
    rows: { id: string; code: string; name: string; roll: number | null; section: string | null; status: StudentStatus; months: number; amount: string }[] };
  const r = data as R;
  return { preview: { className: r.class, fee: r.fee, from: r.from, to: r.to, section: r.section, students: Number(r.students), months: Number(r.months),
    items: Number(r.items), total: r.total, partPaid: Number(r.part_paid), skippedPaid: Number(r.skipped_paid), rows: r.rows ?? [], rowsMore: !!r.rows_more } };
}

export async function waiveClass(input: ClassWaiverInput & { reason: string; total: string; requestId: string }): Promise<DuesResult> {
  await requireRole("institution_admin");
  const p = await parse(classWaiverConfirmSchema, input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("waive_class", {
    p_class: p.data.classId, p_section: p.data.section, p_fee: p.data.feeTypeId, p_from: `${p.data.from}-01`, p_to: `${p.data.to}-01`,
    p_reason: p.data.reason, p_expected_total: p.data.total, p_request_id: p.data.requestId,
  });
  if (error) return dbError(error, "waive_class");
  refresh();
  const r = data as { students: number; items: number; total: string };
  return { ok: branded(await getTranslations("dues.waiver"))("done", { students: Number(r.students), items: Number(r.items), total: formatBDTFixed(r.total) }) };
}

// ───────────────────────── many "Previous balance" entries ─────────────────────────

export type OpeningCandidate = { id: string; code: string; name: string; section: string | null; roll: number | null; status: StudentStatus; hasOpening: boolean };
export type OpeningRowError = "code_required" | "unknown_student" | "duplicate_row" | "invalid_amount" | "invalid_note" | "opening_exists";
export type OpeningPreview = {
  rows: { line: number; code: string | null; studentId: string | null; name: string | null; status: StudentStatus | null; amount: string | null;
    note: string | null; error: OpeningRowError | null }[];
  count: number; ok: number; errors: number; total: string;
};
type RowIn = { code: string; amount: string; note?: string };

export async function loadOpeningCandidates(input: { classId: string; section?: string }): Promise<DuesResult & { students?: OpeningCandidate[] }> {
  await requireRole("institution_admin");
  const p = await parse(classWaiverSchema.pick({ classId: true, section: true }), input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("opening_candidates", { p_class: p.data.classId, p_section: p.data.section });
  if (error) return dbError(error, "opening_candidates");
  type R = { id: string; code: string; name: string; section: string | null; roll: number | null; status: StudentStatus; has_opening: boolean }[];
  return { students: ((data ?? []) as R).map((s) => ({ id: s.id, code: s.code, name: s.name, section: s.section, roll: s.roll, status: s.status, hasOpening: !!s.has_opening })) };
}

const clean = (rows: RowIn[]) => rows.map((r) => ({ code: r.code.trim(), amount: r.amount.trim().replace(/,/g, ""), ...(r.note?.trim() ? { note: r.note.trim() } : {}) }));

export async function previewOpenings(input: { rows: RowIn[] }): Promise<DuesResult & { preview?: OpeningPreview }> {
  await requireRole("institution_admin");
  const p = await parse(openingRowsSchema, input.rows);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("preview_opening_balances", { p_rows: clean(p.data) });
  if (error) return dbError(error, "preview_opening_balances");
  type R = { rows: { line: number; code: string | null; student_id: string | null; name: string | null; status: StudentStatus | null; amount: string | null;
    note: string | null; error: OpeningRowError | null }[]; count: number; ok: number; errors: number; total: string };
  const r = data as R;
  return { preview: { rows: (r.rows ?? []).map((x) => ({ line: Number(x.line), code: x.code, studentId: x.student_id, name: x.name, status: x.status,
    amount: x.amount, note: x.note, error: x.error })), count: Number(r.count), ok: Number(r.ok), errors: Number(r.errors), total: r.total } };
}

export async function addOpenings(input: { rows: RowIn[]; note: string; total: string; requestId: string }): Promise<DuesResult> {
  await requireRole("institution_admin");
  const p = await parse(openingConfirmSchema, input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("add_opening_balances", {
    p_rows: clean(p.data.rows), p_note: p.data.note, p_expected_total: p.data.total, p_request_id: p.data.requestId,
  });
  if (error) return dbError(error, "add_opening_balances");
  refresh();
  const r = data as { count: number; total: string };
  return { ok: branded(await getTranslations("dues.opening"))("done", { count: Number(r.count), total: formatBDTFixed(r.total) }) };
}
