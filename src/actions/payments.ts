"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { paymentSchema, voidSchema } from "@/lib/validators/payment";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

// Fee collection. The only writers are record_payment / void_payment (023, SECURITY DEFINER, audited): the institution,
// the payment date (now), the receipt number and the allocation (oldest first) are decided inside SQL.

export type PaymentResult = ActionResult & { fields?: Record<string, Msg>; id?: string; duplicate?: boolean };

const refresh = (studentId?: string, paymentId?: string) => {
  for (const p of ["/collect", "/students", "/dashboard", "/audit", "/statements", "/income-expense"]) revalidatePath(p);
  if (studentId) revalidatePath(`/students/${studentId}`);
  if (paymentId) revalidatePath(`/collect/${paymentId}`);
};

async function dbError(error: { code?: string; message: string }, op: string): Promise<PaymentResult> {
  const t = branded(await getTranslations("collect.errors"));
  const m = error.message;
  const field = (f: string, msg: Msg): PaymentResult => ({ error: t("fix"), fields: { [f]: msg } });
  if (/possible_duplicate/.test(m)) return { error: t("duplicate"), duplicate: true };
  if (/overpayment/.test(m)) return field("amount", t("overpayment"));
  if (/invalid_amount/.test(m)) return field("amount", t("amount"));
  if (/no_dues/.test(m)) return { error: t("noDues") };
  if (/invalid_selection/.test(m)) return { error: t("selectionChanged") };
  if (/reference_too_long/.test(m)) return field("reference", t("reference"));
  if (/note_too_long/.test(m)) return field("note", t("note"));
  if (/student_not_found/.test(m)) return { error: t("studentNotFound") };
  if (/reason_too_short|reason_too_long/.test(m)) return field("reason", t("voidReason"));
  if (/already_voided/.test(m)) return { error: t("alreadyVoided") };
  if (/funds_committed/.test(m)) return { error: t("fundsCommitted") };
  if (/payment_not_found/.test(m)) return { error: t("paymentNotFound") };
  if (error.code === "42501" || /forbidden/.test(m)) return { error: t("forbidden") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("failed") };
}

async function invalid(e: import("zod").ZodError): Promise<PaymentResult> {
  const fields = await zodFieldMessages(e);
  return { error: Object.keys(fields).length ? branded(await getTranslations("collect.errors"))("fix") : await zodMessage(e), fields };
}

export async function recordPayment(input: unknown): Promise<PaymentResult> {
  await requireRole("institution_admin");
  const p = paymentSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const d = p.data;
  const sb = await createClient();
  const { data, error } = await sb.rpc("record_payment", {
    p_student: d.studentId, p_amount: d.amount, p_method: d.method, p_note: d.note ?? null, p_request_id: d.requestId,
    p_reference: d.reference ?? null, p_obligations: d.obligations ?? null, p_allow_repeat: d.allowRepeat ?? false,
  });
  if (error) return dbError(error, "record_payment");
  refresh(d.studentId, data as string);
  return { ok: branded(await getTranslations("collect"))("saved"), id: data as string };
}

export async function voidPayment(input: unknown): Promise<PaymentResult> {
  await requireRole("institution_admin");
  const p = voidSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const sb = await createClient();
  const { error } = await sb.rpc("void_payment", { p_payment: p.data.id, p_reason: p.data.reason });
  if (error) return dbError(error, "void_payment");
  refresh(undefined, p.data.id);
  return { ok: branded(await getTranslations("collect.receipt"))("voided") };
}
