"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { expenseSchema, incomeSchema, remitSchema, reviewSchema, voidEntrySchema } from "@/lib/validators/finance";
import type { FormState } from "@/actions/institutions";

const MESSAGES: Record<string, string> = {
  insufficient_balance: "পর্যাপ্ত ব্যালেন্স নেই। (Available − Pending remittance)-এর বেশি দেওয়া যায় না।",
  funds_committed: "এই টাকা ইতিমধ্যে remittance-এর জন্য নির্ধারিত, তাই বাতিল করা যাবে না।",
  future_date: "ভবিষ্যতের তারিখ দেওয়া যাবে না।",
  invalid_amount: "পরিমাণ সঠিক নয়।",
  reason_required: "কারণ কমপক্ষে ৫ অক্ষর লিখুন।",
  already_voided: "এটি আগেই বাতিল হয়েছে।",
  entry_not_found: "এন্ট্রি পাওয়া যায়নি।",
  not_pending: "এটি আগেই রিভিউ করা হয়েছে।",
  note_required: "বাতিলের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।",
  submission_not_found: "আবেদন পাওয়া যায়নি।",
};
const friendly = (m?: string) => MESSAGES[Object.keys(MESSAGES).find((k) => m?.includes(k)) ?? ""] ?? "সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।";

export async function recordIncome(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("institution_admin");
  const p = incomeSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).rpc("record_income", {
    p_source: p.data.source, p_amount: p.data.amount, p_date: p.data.date, p_desc: p.data.description ?? "", p_request_id: p.data.requestId,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/income-expense"); revalidatePath("/dashboard");
  return { ok: "আয় যোগ হয়েছে" };
}

export async function recordExpense(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("institution_admin");
  const p = expenseSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).rpc("record_expense", {
    p_category: p.data.category, p_amount: p.data.amount, p_date: p.data.date, p_desc: p.data.description ?? "", p_request_id: p.data.requestId,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/income-expense"); revalidatePath("/dashboard");
  return { ok: "ব্যয় যোগ হয়েছে" };
}

export async function voidEntry(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("institution_admin");
  const p = voidEntrySchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).rpc(p.data.kind === "income" ? "void_income" : "void_expense", { p_id: p.data.id, p_reason: p.data.reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/income-expense"); revalidatePath("/dashboard");
  return { ok: "বাতিল হয়েছে" };
}

export async function submitRemittance(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("institution_admin");
  const p = remitSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).rpc("submit_remittance", {
    p_amount: p.data.amount, p_note: p.data.note ?? "", p_request_id: p.data.requestId,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/submissions"); revalidatePath("/dashboard");
  return { ok: "আবেদন জমা হয়েছে। Super Admin-এর অনুমোদনের অপেক্ষায়।" };
}

export async function reviewRemittance(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("super_admin");
  const p = reviewSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: "অনুরোধ সঠিক নয়" };
  const { error } = await (await createClient()).rpc("review_remittance", {
    p_id: p.data.id, p_approve: p.data.approve === "true", p_note: p.data.note ?? "",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/payments"); revalidatePath("/overview");
  return { ok: p.data.approve === "true" ? "অনুমোদিত" : "বাতিল করা হয়েছে" };
}
