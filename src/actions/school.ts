"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { assignmentSchema, classSchema, feeTypeSchema, studentSchema } from "@/lib/validators/school";
import type { FormState } from "@/actions/institutions";

// institution_id always comes from the session, never from the form. RLS re-checks it.
function dbError(code?: string, dup = "এটি আগেই আছে"): string {
  if (code === "23505") return dup;
  if (code === "23503") return "নির্বাচিত তথ্য এই প্রতিষ্ঠানের নয়";
  if (code === "42501") return "অনুমতি নেই";
  return "সংরক্ষণ করা যায়নি";
}

export async function createClass(_: FormState, fd: FormData): Promise<FormState> {
  const me = await requireRole("institution_admin");
  const p = classSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).from("classes").insert({ institution_id: me.institutionId, name: p.data.name });
  if (error) return { error: dbError(error.code, "এই নামের ক্লাস আছে") };
  revalidatePath("/students"); revalidatePath("/fees");
  return { ok: "ক্লাস যোগ হয়েছে" };
}

export async function createStudent(_: FormState, fd: FormData): Promise<FormState> {
  const me = await requireRole("institution_admin");
  const p = studentSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const d = p.data;
  const { error } = await (await createClient()).from("students").insert({
    institution_id: me.institutionId, student_code: d.studentCode, full_name: d.fullName,
    guardian_name: d.guardianName || null, guardian_phone: d.guardianPhone || null, class_id: d.classId || null,
  });
  if (error) return { error: dbError(error.code, "এই Student ID আগেই আছে") };
  revalidatePath("/students");
  return { ok: "শিক্ষার্থী যোগ হয়েছে" };
}

export async function createFeeType(_: FormState, fd: FormData): Promise<FormState> {
  const me = await requireRole("institution_admin");
  const p = feeTypeSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).from("fee_types").insert({
    institution_id: me.institutionId, name: p.data.name, frequency: p.data.frequency, default_amount: p.data.defaultAmount,
  });
  if (error) return { error: dbError(error.code, "এই নামের ফি আছে") };
  revalidatePath("/fees");
  return { ok: "ফি টাইপ যোগ হয়েছে" };
}

export async function assignFee(_: FormState, fd: FormData): Promise<FormState> {
  const me = await requireRole("institution_admin");
  const p = assignmentSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0].message };
  const { error } = await (await createClient()).from("fee_assignments").insert({
    institution_id: me.institutionId, student_id: p.data.studentId, fee_type_id: p.data.feeTypeId,
    amount: p.data.amount, start_month: `${p.data.startMonth}-01`,
  });
  if (error) return { error: dbError(error.code, "এই মাস থেকে এই ফি আগেই বরাদ্দ আছে") };
  revalidatePath(`/students/${p.data.studentId}`);
  return { ok: "ফি বরাদ্দ হয়েছে" };
}
