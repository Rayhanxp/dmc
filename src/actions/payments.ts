"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { paymentSchema, voidSchema } from "@/lib/validators/payment";
import type { FormState } from "@/actions/institutions";

const MESSAGES: Record<string, string> = {
  overpayment: "পরিমাণ বকেয়ার চেয়ে বেশি। ওভারপেমেন্ট গ্রহণ করা হয় না।",
  no_dues: "এই শিক্ষার্থীর কোনো বকেয়া নেই।",
  student_not_found: "শিক্ষার্থী পাওয়া যায়নি।",
  invalid_amount: "পরিমাণ সঠিক নয়।",
  reason_required: "কারণ কমপক্ষে ৫ অক্ষর লিখুন।",
  already_voided: "এই পেমেন্ট আগেই বাতিল হয়েছে।",
  payment_not_found: "পেমেন্ট পাওয়া যায়নি।",
};
function friendly(msg?: string) {
  const key = Object.keys(MESSAGES).find((k) => msg?.includes(k));
  return key ? MESSAGES[key] : "সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।";
}

export async function ensureObligations() {
  await requireRole("institution_admin");
  const supabase = await createClient();
  await supabase.rpc("generate_my_obligations"); // idempotent
}

export async function recordPayment(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("institution_admin");
  const p = paymentSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_payment", {
    p_student: p.data.studentId, p_amount: p.data.amount, p_method: p.data.method,
    p_note: p.data.note ?? "", p_request_id: p.data.requestId,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/collect");
  redirect(`/collect/${data}`);
}

export async function voidPayment(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("institution_admin");
  const p = voidSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_payment", { p_payment: p.data.paymentId, p_reason: p.data.reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/collect/${p.data.paymentId}`);
  return { ok: "পেমেন্ট বাতিল হয়েছে। বকেয়া আবার যুক্ত হয়েছে।" };
}
