"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import type { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { importConfirmSchema, importRowsSchema } from "@/lib/validators/student-import";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

// Existing-students import (migration 028; 035: student IDs automatic, keyed by class + name + father / phone): a preview (reads only, one error code per row) and a confirm that repeats
// the preview's total, the past-months tick and one request id (= the import batch id). SQL refuses a confirm whose
// total changed (preview_changed) and returns the stored result for a repeated request id, so a retry never imports
// twice; rows whose student is already there are skipped, so uploading the same file again creates nothing.

export type ImportResult = ActionResult & { fields?: Record<string, Msg>; stale?: boolean };
export type ImportRowError =
  | "name_required" | "invalid_name" | "class_required" | "unknown_class" | "ambiguous_class" | "invalid_father_name"
  | "invalid_mother_name" | "invalid_student_phone" | "invalid_phone" | "invalid_student_code" | "fee_start_required" | "invalid_month" | "invalid_admitted_on"
  | "before_admission" | "invalid_amount" | "no_monthly_fee" | "monthly_fee_ambiguous" | "invalid_balance" | "duplicate_row"
  | "duplicate_code_in_file" | "duplicate_student_code";
export type ImportPreviewRow = {
  line: number; code: string | null; name: string | null; classId: string | null; className: string | null; classNameBn: string | null;
  fatherName: string | null; motherName: string | null; studentPhone: string | null; phone: string | null;
  /** no father's name and no phone: cannot be matched to a student already there (035) */ unkeyed: boolean; admittedOn: string | null; feeStart: string | null;
  monthlyFee: string | null; perMonth: string | null; previousBalance: string | null; existing: boolean; monthsNow: number; charges: string;
  pastMonths: number; pastTotal: string; error: ImportRowError | null;
};
export type ImportPreview = {
  rows: ImportPreviewRow[]; count: number; new: number; existing: number; errors: number; unkeyed: number; charges: string; opening: string; total: string;
  pastRows: number; pastTotal: string; pastFrom: string | null; pastTo: string | null; thisMonth: string;
};
type RowIn = z.input<typeof importRowsSchema>[number];

async function dbError(error: { code?: string; message: string }, op: string): Promise<ImportResult> {
  const t = branded(await getTranslations("students.import.errors"));
  const m = error.message;
  if (/note_required|invalid_note/.test(m)) return { error: t("fix"), fields: { note: t("note") } };
  if (/preview_changed/.test(m)) return { error: t("changed"), stale: true };
  const map: [RegExp, Parameters<typeof t>[0]][] = [
    [/rows_invalid/, "rowsInvalid"], [/too_many_rows/, "tooManyRows"], [/no_rows/, "noRows"], [/past_not_confirmed/, "pastNotConfirmed"],
    [/duplicate_student_code/, "duplicateCode"], [/invalid_request/, "failed"],
  ];
  for (const [re, key] of map) if (re.test(m)) return { error: t(key) };
  if (error.code === "42501" || /forbidden/.test(m)) return { error: t("forbidden") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("failed") };
}

async function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): Promise<{ data: z.infer<S> } | { fail: ImportResult }> {
  const p = schema.safeParse(input);
  if (p.success) return { data: p.data };
  const fields = await zodFieldMessages(p.error);
  return { fail: { error: Object.keys(fields).length ? branded(await getTranslations("students.import.errors"))("fix") : await zodMessage(p.error), fields } };
}

export async function previewImport(input: { rows: RowIn[] }): Promise<ImportResult & { preview?: ImportPreview }> {
  await requireRole("institution_admin");
  const p = await parse(importRowsSchema, input.rows);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("preview_student_import", { p_rows: p.data });
  if (error) return dbError(error, "preview_student_import");
  type R = { rows: { line: number; code: string | null; name: string | null; class_id: string | null; class_name: string | null; class_name_bn: string | null;
      father_name: string | null; mother_name: string | null; student_phone: string | null; phone: string | null; unkeyed: boolean; admitted_on: string | null; fee_start: string | null; monthly_fee: string | null;
      per_month: string | null; previous_balance: string | null; existing: boolean; months_now: number; charges: string; past_months: number;
      past_total: string; error: ImportRowError | null }[];
    count: number; new: number; existing: number; errors: number; unkeyed: number; charges: string; opening: string; total: string; past_rows: number;
    past_total: string; past_from: string | null; past_to: string | null; this_month: string };
  const r = data as R;
  return { preview: {
    rows: (r.rows ?? []).map((x) => ({ line: Number(x.line), code: x.code, name: x.name, classId: x.class_id, className: x.class_name,
      classNameBn: x.class_name_bn, fatherName: x.father_name, motherName: x.mother_name, studentPhone: x.student_phone, phone: x.phone,
      unkeyed: !!x.unkeyed, admittedOn: x.admitted_on, feeStart: x.fee_start,
      monthlyFee: x.monthly_fee, perMonth: x.per_month, previousBalance: x.previous_balance, existing: !!x.existing, monthsNow: Number(x.months_now),
      charges: x.charges, pastMonths: Number(x.past_months), pastTotal: x.past_total, error: x.error })),
    count: Number(r.count), new: Number(r.new), existing: Number(r.existing), errors: Number(r.errors), unkeyed: Number(r.unkeyed ?? 0), charges: r.charges, opening: r.opening,
    total: r.total, pastRows: Number(r.past_rows), pastTotal: r.past_total, pastFrom: r.past_from, pastTo: r.past_to, thisMonth: r.this_month,
  } };
}

export async function runImport(input: { rows: RowIn[]; note: string; total: string; pastOk: boolean; requestId: string }):
  Promise<ImportResult & { done?: { created: number; skipped: number; firstNo: string | null; lastNo: string | null } }> {
  await requireRole("institution_admin");
  const p = await parse(importConfirmSchema, input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("import_students", {
    p_rows: p.data.rows, p_note: p.data.note, p_expected_total: p.data.total, p_past_ok: p.data.pastOk, p_request_id: p.data.requestId,
  });
  if (error) return dbError(error, "import_students");
  for (const path of ["/students", "/dues", "/collect", "/audit", "/dashboard"]) revalidatePath(path);
  const r = data as { created: number; skipped: number; first_no?: string | null; last_no?: string | null };
  const t = branded(await getTranslations("students.import"));
  return { ok: t("done", { created: Number(r.created), skipped: Number(r.skipped) }),
    done: { created: Number(r.created), skipped: Number(r.skipped), firstNo: r.first_no ?? null, lastNo: r.last_no ?? null } };
}
