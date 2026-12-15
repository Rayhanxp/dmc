"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import type { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { classFeesSchema, classSchema, feeTypeSchema, templateSchema, toggleSchema } from "@/lib/validators/classes";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

// Settings → Fee categories and Classes. Every write is one audited SECURITY DEFINER function (migration 019);
// the institution always comes from the session inside SQL, never from the client. The UI calls these directly.

export type FormResult = ActionResult & { fields?: Record<string, Msg> };

const PATHS = ["/account/settings", "/students", "/audit"];
const refresh = () => PATHS.forEach((p) => revalidatePath(p));

/** SQL `raise exception '<code>'` → a translated message, with the form field it belongs to when there is one. */
async function dbError(error: { code?: string; message: string }, op: string): Promise<FormResult> {
  const t = branded(await getTranslations("school.errors"));
  const m = error.message;
  const field = (f: string, msg: Msg): FormResult => ({ error: t("fix"), fields: { [f]: msg } });
  if (/duplicate_class/.test(m)) return field("name", t("duplicateClass"));
  if (/duplicate_fee_type/.test(m) && op !== "set_class_fees") return field("name", t("duplicateFeeType"));
  if (/frequency_in_use/.test(m)) return field("frequency", t("frequencyInUse"));
  if (/name_too_short|name_required/.test(m)) return field("name", t("nameRequired"));
  if (/name_too_long/.test(m)) return field("name", t("nameTooLong"));
  if (/invalid_amount/.test(m)) return op === "set_class_fees" ? { error: t("amountInvalid") } : field("amount", t("amountInvalid"));
  if (/invalid_fee_type|duplicate_fee_type/.test(m)) return { error: t("feeTypeUnavailable") };
  if (/not_found/.test(m)) return { error: t("notFound") };
  if (error.code === "42501" || /forbidden/.test(m)) return { error: t("forbidden") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("failed") };
}

async function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): Promise<{ data: z.infer<S> } | { fail: FormResult }> {
  const p = schema.safeParse(input);
  if (p.success) return { data: p.data };
  const fields = await zodFieldMessages(p.error);
  return { fail: { error: Object.keys(fields).length ? branded(await getTranslations("school.errors"))("fix") : await zodMessage(p.error), fields } };
}

export async function saveFeeType(input: { id?: string; name: string; frequency: string; amount: string }): Promise<FormResult> {
  await requireRole("institution_admin");
  const p = await parse(feeTypeSchema, input);
  if ("fail" in p) return p.fail;
  const { id, name, frequency, amount } = p.data;
  const sb = await createClient();
  const { error } = id
    ? await sb.rpc("update_fee_type", { p_id: id, p_name: name, p_frequency: frequency, p_default_amount: amount })
    : await sb.rpc("create_fee_type", { p_name: name, p_frequency: frequency, p_default_amount: amount });
  if (error) return dbError(error, id ? "update_fee_type" : "create_fee_type");
  refresh();
  const t = branded(await getTranslations("school.fees"));
  return { ok: id ? t("saved", { name }) : t("created", { name }) };
}

export async function setFeeTypeActive(input: { id: string; on: boolean }): Promise<FormResult> {
  await requireRole("institution_admin");
  const p = await parse(toggleSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("set_fee_type_active", { p_id: p.data.id, p_active: p.data.on });
  if (error) return dbError(error, "set_fee_type_active");
  refresh();
  const t = branded(await getTranslations("school.fees"));
  return { ok: p.data.on ? t("restored") : t("archivedOk") };
}

export async function saveClass(input: { id?: string; name: string; nameBn?: string; level?: string; sortOrder?: string }): Promise<FormResult> {
  await requireRole("institution_admin");
  const p = await parse(classSchema, input);
  if ("fail" in p) return p.fail;
  const { id, name, nameBn, level, sortOrder } = p.data;
  const sb = await createClient();
  if (id && sortOrder === undefined) return { error: branded(await getTranslations("school.errors"))("fix"), fields: { sortOrder: branded(await getTranslations("validation"))("sortOrder") } };
  const { error } = id
    ? await sb.rpc("update_class", { p_id: id, p_name: name, p_name_bn: nameBn ?? null, p_level: level ?? null, p_sort_order: sortOrder! })
    : await sb.rpc("create_class", { p_name: name, p_name_bn: nameBn ?? null, p_level: level ?? null, p_sort_order: sortOrder ?? null });
  if (error) return dbError(error, id ? "update_class" : "create_class");
  refresh();
  const t = branded(await getTranslations("school.classes"));
  return { ok: id ? t("saved", { name }) : t("created", { name }) };
}

export async function setClassArchived(input: { id: string; on: boolean }): Promise<FormResult> {
  await requireRole("institution_admin");
  const p = await parse(toggleSchema, input);
  if ("fail" in p) return p.fail;
  const { error } = await (await createClient()).rpc("set_class_archived", { p_id: p.data.id, p_archived: p.data.on });
  if (error) return dbError(error, "set_class_archived");
  refresh();
  const t = branded(await getTranslations("school.classes"));
  return { ok: p.data.on ? t("archivedOk") : t("restored") };
}

export async function saveClassFees(input: { classId: string; fees: { feeTypeId: string; amount: string }[] }): Promise<FormResult> {
  await requireRole("institution_admin");
  const p = await parse(classFeesSchema, input);
  if ("fail" in p) return p.fail;
  const fees = p.data.fees.map((f) => ({ fee_type_id: f.feeTypeId, amount: f.amount }));
  const { error } = await (await createClient()).rpc("set_class_fees", { p_class: p.data.classId, p_fees: fees });
  if (error) return dbError(error, "set_class_fees");
  refresh();
  return { ok: branded(await getTranslations("school.classes"))("feesSaved") };
}

export async function addTemplateClasses(input: { keys: string[] }): Promise<FormResult> {
  await requireRole("institution_admin");
  const p = await parse(templateSchema, input);
  if ("fail" in p) return p.fail;
  const { data, error } = await (await createClient()).rpc("add_classes_from_template", { p_keys: p.data.keys });
  if (error) return dbError(error, "add_classes_from_template");
  refresh();
  const t = branded(await getTranslations("school.classes"));
  const n = Number(data ?? 0);
  return { ok: n > 0 ? t("templateAdded", { n }) : t("templateNone") };
}
