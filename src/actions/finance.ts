"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, requireRole } from "@/lib/auth";
import { categoryActiveSchema, categorySchema, entrySchema, remitSchema, voidEntrySchema } from "@/lib/validators/finance";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

// Income & expenses (5.4) and the payment to the owner. Every write is one SECURITY DEFINER function (migration 027 /
// 011 / 018b) that decides the institution, checks who may do it (paid_by, own entries, the cap) and writes the audit
// row. The Super Admin's only writes here: an expense paid by head office, voiding an expense, and categories.

export type FinanceResult = ActionResult & { fields?: Record<string, Msg>; id?: string };

const IA_PATHS = ["/income-expense", "/dashboard", "/submissions", "/audit", "/statements"];
function refresh(inst?: string) {
  for (const p of IA_PATHS) revalidatePath(p);
  revalidatePath("/overview");
  revalidatePath("/payments");
  revalidatePath("/reports");
  if (inst) revalidatePath(`/institutions/${inst}`);
}

async function dbError(error: { code?: string; message: string }, op: string): Promise<FinanceResult> {
  const t = branded(await getTranslations("finance.errors"));
  const m = error.message;
  const field = (f: string, msg: Msg): FinanceResult => ({ error: t("fix"), fields: { [f]: msg } });
  if (/insufficient_balance/.test(m)) return field("amount", t("insufficient"));
  if (/invalid_amount/.test(m)) return field("amount", t("amount"));
  if (/future_date/.test(m)) return field("date", t("futureDate"));
  if (/invalid_period/.test(m)) return field("forMonth", t("invalidPeriod"));
  if (/category_inactive/.test(m)) return field("categoryId", t("categoryInactive"));
  if (/category_not_found/.test(m)) return field("categoryId", t("categoryNotFound"));
  if (/duplicate_category/.test(m)) return field("name", t("duplicateCategory"));
  if (/invalid_name/.test(m)) return field("name", t("categoryName"));
  if (/reason_required/.test(m)) return field("reason", t("reason"));
  if (/already_voided/.test(m)) return { error: t("alreadyVoided") };
  if (/funds_committed/.test(m)) return { error: t("fundsCommitted") };
  if (/not_own_entry/.test(m)) return { error: t("notOwn") };
  if (/entry_not_found/.test(m)) return { error: t("notFound") };
  if (/duplicate_reference/.test(m)) return field("reference", t("duplicateReference"));
  if (/institution_not_found/.test(m)) return { error: t("institutionNotFound") };
  if (error.code === "42501" || /forbidden/.test(m)) return { error: t("forbidden") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("failed") };
}

async function invalid(e: import("zod").ZodError): Promise<FinanceResult> {
  const fields = await zodFieldMessages(e);
  return { error: Object.keys(fields).length ? branded(await getTranslations("finance.errors"))("fix") : await zodMessage(e), fields };
}

/** Admin of an institution or Super Admin; the database decides what each may do. */
async function signedIn() {
  const me = await getSessionProfile();
  if (!me || !me.passwordSetAt || (me.role !== "institution_admin" && me.role !== "super_admin")) return null;
  return me;
}

/** Institution Admin: an expense paid from collected money (capped at Available − Pending) or other income.
 *  Super Admin: only an expense paid by head office, for the institution named by `inst`. */
export async function recordEntry(input: unknown): Promise<FinanceResult> {
  const me = await signedIn();
  const t = branded(await getTranslations("finance"));
  if (!me) return { error: branded(await getTranslations("finance.errors"))("forbidden") };
  const p = entrySchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const d = p.data;
  const sa = me.role === "super_admin";
  if (sa && (d.kind !== "expense" || !d.inst)) return { error: branded(await getTranslations("finance.errors"))("forbidden") };
  const sb = await createClient();
  const { data, error } = d.kind === "income"
    ? await sb.rpc("record_income", { p_category_id: d.categoryId, p_amount: d.amount, p_date: d.date, p_desc: d.note ?? "", p_request_id: d.requestId })
    : await sb.rpc("record_expense", {
        p_category_id: d.categoryId, p_amount: d.amount, p_date: d.date, p_desc: d.note ?? "", p_request_id: d.requestId,
        p_method: d.method ?? null, p_paid_by: sa ? "headquarters" : "institution", p_inst: sa ? d.inst : null,
      });
  if (error) return dbError(error, d.kind === "income" ? "record_income" : "record_expense");
  refresh(sa ? d.inst : undefined);
  return { ok: d.kind === "income" ? t("savedIncome") : sa ? t("savedHq") : t("savedExpense"), id: data as string };
}

/** Void with a reason (≥ 10). Institution Admin: only entries they recorded. Super Admin: any expense, never income. */
export async function voidEntry(input: unknown): Promise<FinanceResult> {
  const me = await signedIn();
  if (!me) return { error: branded(await getTranslations("finance.errors"))("forbidden") };
  const p = voidEntrySchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  if (me.role === "super_admin" && p.data.kind !== "expense") return { error: branded(await getTranslations("finance.errors"))("forbidden") };
  const sb = await createClient();
  const { error } = await sb.rpc(p.data.kind === "income" ? "void_income" : "void_expense", { p_id: p.data.id, p_reason: p.data.reason });
  if (error) return dbError(error, p.data.kind === "income" ? "void_income" : "void_expense");
  refresh(p.data.inst);
  return { ok: branded(await getTranslations("finance"))("voided") };
}

export async function addCategory(input: unknown): Promise<FinanceResult> {
  const me = await signedIn();
  if (!me) return { error: branded(await getTranslations("finance.errors"))("forbidden") };
  const p = categorySchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const sb = await createClient();
  const { data, error } = await sb.rpc("add_finance_category", { p_kind: p.data.kind, p_name: p.data.name, p_inst: p.data.inst ?? null });
  if (error) return dbError(error, "add_finance_category");
  refresh(p.data.inst);
  return { ok: branded(await getTranslations("finance.categories"))("added"), id: data as string };
}

export async function setCategoryActive(input: unknown): Promise<FinanceResult> {
  const me = await signedIn();
  if (!me) return { error: branded(await getTranslations("finance.errors"))("forbidden") };
  const p = categoryActiveSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const sb = await createClient();
  const { error } = await sb.rpc("set_finance_category_active", { p_id: p.data.id, p_active: p.data.active });
  if (error) return dbError(error, "set_finance_category_active");
  refresh(p.data.inst);
  const t = branded(await getTranslations("finance.categories"));
  return { ok: p.data.active ? t("activated") : t("deactivated") };
}

/** Payment to the owner: pending until the Super Admin approves; never above Available − Pending (checked in SQL). */
export async function submitRemittance(input: unknown): Promise<FinanceResult> {
  await requireRole("institution_admin");
  const p = remitSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const d = p.data;
  const sb = await createClient();
  const { data, error } = await sb.rpc("submit_remittance", {
    p_amount: d.amount, p_note: d.note ?? "", p_request_id: d.requestId, p_period: `${d.forMonth}-01`, p_method: d.method,
    p_paid_on: d.paidOn, p_reference: d.reference ?? null,
  });
  if (error) return dbError(error, "submit_remittance");
  refresh();
  return { ok: branded(await getTranslations("submissions.form"))("saved"), id: data as string };
}
