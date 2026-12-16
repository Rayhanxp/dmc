"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import type { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import {
  backfillSchema, classChangeSchema, editStudentSchema, newStudentSchema, openingBalanceSchema, statusSchema, studentFeeSchema, waiveSchema,
} from "@/lib/validators/students";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

// Students. Every write is one audited SECURITY DEFINER function (migration 020); the institution and every month
// (when fees start or stop) are decided inside SQL from the session and the Dhaka date — never from the client.

export type StudentResult = ActionResult & { fields?: Record<string, Msg>; warn?: Msg; id?: string };

const refresh = (id?: string) => {
  for (const p of ["/students", "/audit", "/account/settings", "/collect"]) revalidatePath(p);
  if (id) revalidatePath(`/students/${id}`);
};

/** SQL `raise exception '<code>'` → translated message, on the form field it belongs to when there is one. */
async function dbError(error: { code?: string; message: string }, op: string): Promise<StudentResult> {
  const t = branded(await getTranslations("students.errors"));
  const m = error.message;
  const field = (f: string, msg: Msg): StudentResult => ({ error: t("fix"), fields: { [f]: msg } });
  const map: [RegExp, string, Parameters<typeof t>[0]][] = [
    [/duplicate_student_code/, "code", "duplicateCode"],
    [/student_code_required|invalid_student_code/, "code", "code"],
    [/name_required|invalid_name/, "name", "name"],
    [/invalid_phone/, "guardianPhone", "phone"],
    [/invalid_section/, "section", "section"],
    [/invalid_roll/, "roll", "roll"],
    [/invalid_guardian_name/, "guardianName", "tooLong"],
    [/invalid_address/, "address", "tooLong"],
    [/invalid_admitted_on/, "admittedOn", "admittedOn"],
    [/admission_after_fees/, "admittedOn", "admissionAfterFees"],
    [/before_admission/, "month", "beforeAdmission"],
    [/note_required|invalid_note/, "note", "note"],
    [/reason_too_short/, "reason", "waiveReason"],
    [/same_class/, "classId", "sameClass"],
    [/invalid_class/, "classId", "classUnavailable"],
    [/reason_required|invalid_reason/, "reason", "reason"],
    [/invalid_month/, "month", "month"],
  ];
  for (const [re, f, key] of map) if (re.test(m)) return field(f, t(key));
  if (/invalid_amount/.test(m)) return op === "create_student" ? { error: t("amount") } : field("amount", t("amount"));
  if (/invalid_fee_type|duplicate_fee_type|invalid_fees/.test(m)) return { error: t("feeUnavailable") };
  if (/student_not_active/.test(m)) return { error: t("notActive") };
  if (/already_charged/.test(m)) return { error: t("alreadyCharged") };
  if (/backfill_changed/.test(m)) return { error: t("backfillChanged") };
  if (/admission_only/.test(m)) return { error: t("admissionOnly") };
  if (/opening_exists/.test(m)) return { error: t("openingExists") };
  if (/system_fee_name_taken/.test(m)) return { error: t("systemFeeNameTaken") };
  if (/nothing_to_waive/.test(m)) return { error: t("nothingToWaive") };
  if (/not_found/.test(m)) return { error: t("notFound") };
  if (error.code === "42501" || /forbidden/.test(m)) return { error: t("forbidden") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("failed") };
}

async function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): Promise<{ data: z.infer<S> } | { fail: StudentResult }> {
  const p = schema.safeParse(input);
  if (p.success) return { data: p.data };
  const fields = await zodFieldMessages(p.error);
  return { fail: { error: Object.keys(fields).length ? branded(await getTranslations("students.errors"))("fix") : await zodMessage(p.error), fields } };
}

/** Another active student of the same class and section already has this roll: saved, but say so (plan S2). */
async function rollWarning(sb: Awaited<ReturnType<typeof createClient>>, inst: string, id: string, roll?: number): Promise<Msg | undefined> {
  if (!roll) return undefined;
  const { data: me } = await sb.from("students").select("class_id, section").eq("id", id).maybeSingle();
  if (!me?.class_id) return undefined;
  let q = sb.from("students").select("id", { count: "exact", head: true })
    .eq("institution_id", inst).eq("class_id", me.class_id).eq("roll", roll).eq("status", "active").neq("id", id);
  q = me.section ? q.eq("section", me.section) : q.is("section", null);
  const { count } = await q;
  return count ? branded(await getTranslations("students.dialog"))("rollTaken", { roll }) : undefined;
}

export type NewStudentInput = {
  code: string; name: string; classId?: string; section?: string; roll?: string; guardianName?: string; guardianPhone?: string;
  address?: string; admittedOn: string; feesFrom: string; backfillTotal?: string; existing?: boolean; fees: { feeTypeId: string; amount: string }[];
};

const feeJson = (fees: { feeTypeId: string; amount: string }[]) => fees.map((f) => ({ fee_type_id: f.feeTypeId, amount: f.amount }));

/** What admission would charge now when fees start in a past month (read-only; 022b preview_admission). */
export type AdmissionPreview = {
  feesFrom: string; thisMonth: string; count: number; past: number; perMonth: string | null; total: string;
  months: { period: string; amount: string; items: { name: string; nameBn: string | null; amount: string }[] }[];
};
export async function previewAdmission(input: NewStudentInput): Promise<StudentResult & { preview?: AdmissionPreview }> {
  await requireRole("institution_admin");
  const p = await parse(newStudentSchema, input);
  if ("fail" in p) return p.fail;
  const d = p.data;
  if (!d.classId) return { error: branded(await getTranslations("students.errors"))("fix"), fields: { classId: branded(await getTranslations("validation"))("pickClass") } };
  const { data, error } = await (await createClient()).rpc("preview_admission", {
    p_class: d.classId, p_admitted_on: d.admittedOn, p_fees_from: `${d.feesFrom}-01`, p_fees: feeJson(d.fees),
    p_existing: !!d.existing,
  });
  if (error) return dbError(error, "preview_admission");
  type R = { fees_from: string; this_month: string; count: number; past: number; per_month: string | null; total: string;
    months: { period: string; amount: string; items: { name: string; name_bn: string | null; amount: string }[] }[] };
  const r = data as R;
  return { preview: { feesFrom: r.fees_from, thisMonth: r.this_month, count: Number(r.count), past: Number(r.past), perMonth: r.per_month, total: r.total,
    months: r.months.map((m) => ({ period: m.period, amount: m.amount, items: m.items.map((i) => ({ name: i.name, nameBn: i.name_bn, amount: i.amount })) })) } };
}

export async function createStudent(input: NewStudentInput): Promise<StudentResult> {
  const me = await requireRole("institution_admin");
  const p = await parse(newStudentSchema, input);
  if ("fail" in p) return p.fail;
  const d = p.data;
  const sb = await createClient();
  const { data, error } = await sb.rpc("create_student", {
    p_code: d.code, p_name: d.name, p_class: d.classId ?? null, p_section: d.section ?? null, p_roll: d.roll ?? null,
    p_guardian_name: d.guardianName ?? null, p_guardian_phone: d.guardianPhone ?? null, p_address: d.address ?? null,
    p_admitted_on: d.admittedOn, p_fees: feeJson(d.fees), p_fees_from: `${d.feesFrom}-01`, p_backfill_total: d.backfillTotal ?? null,
    p_existing: !!d.existing,
  });
  if (error) return dbError(error, "create_student");
  const id = String(data);
  refresh(id);
  const t = branded(await getTranslations("students.dialog"));
  return { ok: t("created", { name: d.name }), id, warn: await rollWarning(sb, me.institutionId!, id, d.roll) };
}

export type EditStudentInput = Omit<NewStudentInput, "classId" | "feesFrom" | "fees" | "backfillTotal" | "existing"> & { id: string };

export async function updateStudent(input: EditStudentInput): Promise<StudentResult> {
  const me = await requireRole("institution_admin");
  const p = await parse(editStudentSchema, input);
  if ("fail" in p) return p.fail;
  const d = p.data;
  const sb = await createClient();
  const { error } = await sb.rpc("update_student", {
    p_id: d.id, p_code: d.code, p_name: d.name, p_section: d.section ?? null, p_roll: d.roll ?? null,
    p_guardian_name: d.guardianName ?? null, p_guardian_phone: d.guardianPhone ?? null, p_address: d.address ?? null, p_admitted_on: d.admittedOn,
  });
  if (error) return dbError(error, "update_student");
  refresh(d.id);
  const t = branded(await getTranslations("students.dialog"));
  return { ok: t("saved", { name: d.name }), warn: await rollWarning(sb, me.institutionId!, d.id, d.roll) };
}

export async function setStudentStatus(input: { id: string; status: string; reason?: string }): Promise<StudentResult> {
  await requireRole("institution_admin");
  const p = await parse(statusSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("set_student_status", { p_id: p.data.id, p_status: p.data.status, p_reason: p.data.reason ?? null });
  if (error) return dbError(error, "set_student_status");
  refresh(p.data.id);
  const t = branded(await getTranslations("students.status"));
  return { ok: p.data.status === "active" ? t("doneActive") : p.data.status === "graduated" ? t("doneGraduated") : t("doneInactive") };
}

export async function changeStudentClass(input: { id: string; classId: string; reason?: string }): Promise<StudentResult> {
  await requireRole("institution_admin");
  const p = await parse(classChangeSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("change_student_class", { p_id: p.data.id, p_class: p.data.classId, p_reason: p.data.reason ?? null });
  if (error) return dbError(error, "change_student_class");
  refresh(p.data.id);
  return { ok: branded(await getTranslations("students.classChange"))("done") };
}

export async function setStudentFee(input: { id: string; feeTypeId: string; amount?: string; month?: string }): Promise<StudentResult> {
  await requireRole("institution_admin");
  const p = await parse(studentFeeSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("set_student_fee", {
    p_id: p.data.id, p_fee_type: p.data.feeTypeId, p_amount: p.data.amount ?? null, p_month: p.data.month ? `${p.data.month}-01` : null,
  });
  if (error) return dbError(error, "set_student_fee");
  refresh(p.data.id);
  const t = branded(await getTranslations("students.fee"));
  return { ok: p.data.amount ? t("done") : t("doneStopped") };
}

/** Past months of one category from a month (read-only; 022b preview_backfill). */
export type BackfillPreview = {
  name: string; nameBn: string | null; frequency: "monthly" | "one_time"; amount: string; startsOn: string; endMonth: string | null;
  continues: boolean; months: string[]; count: number; total: string; admittedOn: string;
};
export async function previewBackfill(input: { id: string; feeTypeId: string; month: string }): Promise<StudentResult & { preview?: BackfillPreview }> {
  await requireRole("institution_admin");
  const p = await parse(backfillSchema, input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("preview_backfill", { p_student: p.data.id, p_fee: p.data.feeTypeId, p_starts_on: `${p.data.month}-01` });
  if (error) return dbError(error, "preview_backfill");
  type R = { name: string; name_bn: string | null; frequency: BackfillPreview["frequency"]; amount: string; starts_on: string; end_month: string | null;
    continues: boolean; months: string[]; count: number; total: string; admitted_on: string };
  const r = data as R;
  return { preview: { name: r.name, nameBn: r.name_bn, frequency: r.frequency, amount: r.amount, startsOn: r.starts_on, endMonth: r.end_month,
    continues: !!r.continues, months: r.months ?? [], count: Number(r.count), total: r.total, admittedOn: r.admitted_on } };
}

/** Creates the previewed months (one audited transaction). Refused if the plan changed since the preview. */
export async function backfillFee(input: { id: string; feeTypeId: string; month: string; total: string }): Promise<StudentResult> {
  await requireRole("institution_admin");
  const p = await parse(backfillSchema, input);
  if ("fail" in p) return p.fail;
  if (!p.data.total) return { error: branded(await getTranslations("students.errors"))("backfillChanged") };
  const { data, error } = await (await createClient()).rpc("backfill_fee", {
    p_student: p.data.id, p_fee: p.data.feeTypeId, p_starts_on: `${p.data.month}-01`, p_expected_total: p.data.total,
  });
  if (error) return dbError(error, "backfill_fee");
  refresh(p.data.id);
  return { ok: branded(await getTranslations("students.backfill"))("done", { count: Number((data as { count?: number })?.count ?? 0) }) };
}

export async function addOpeningBalance(input: { id: string; amount: string; note: string }): Promise<StudentResult> {
  await requireRole("institution_admin");
  const p = await parse(openingBalanceSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("add_opening_balance", { p_student: p.data.id, p_amount: p.data.amount, p_note: p.data.note });
  if (error) return dbError(error, "add_opening_balance");
  refresh(p.data.id);
  return { ok: branded(await getTranslations("students.opening"))("done") };
}

export async function waiveObligation(input: { id: string; obligationId: string; reason: string }): Promise<StudentResult> {
  await requireRole("institution_admin");
  const p = await parse(waiveSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("waive_obligation", { p_obligation: p.data.obligationId, p_reason: p.data.reason });
  if (error) return dbError(error, "waive_obligation");
  refresh(p.data.id);
  return { ok: branded(await getTranslations("students.waive"))("done") };
}
