"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { institutionSchema, inviteAdminSchema } from "@/lib/validators/institution";

export type FormState = { error?: string; ok?: string };

export async function createInstitution(_: FormState, fd: FormData): Promise<FormState> {
  await requireRole("super_admin");
  const parsed = institutionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_institution", {
    p_name: parsed.data.name, p_code: parsed.data.code, p_address: parsed.data.address,
    p_name_bn: parsed.data.nameBn ?? null, p_phone: parsed.data.phone ?? null, p_eiin: parsed.data.eiin ?? null,
    p_board_college_code: parsed.data.boardCollegeCode ?? null, p_established_year: parsed.data.establishedYear ?? null,
  });
  if (error) return { error: error.code === "23505"
    ? (/eiin/.test(error.message) ? "এই EIIN আগেই ব্যবহৃত" : /board_code/.test(error.message) ? "এই বোর্ড কোড আগেই ব্যবহৃত" : "এই কোড আগেই ব্যবহৃত")
    : "প্রতিষ্ঠান তৈরি করা যায়নি" };
  revalidatePath("/institutions");
  redirect(`/institutions/${data}`);
}

export async function setStatus(id: string, status: "active" | "inactive") {
  await requireRole("super_admin");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_institution_status", { p_id: id, p_status: status });
  if (error) throw new Error("স্ট্যাটাস বদলানো যায়নি");
  revalidatePath(`/institutions/${id}`);
  revalidatePath("/institutions");
}

export async function inviteAdmin(_: FormState, fd: FormData): Promise<FormState> {
  const me = await requireRole("super_admin");
  const parsed = inviteAdminSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { institutionId, fullName, email } = parsed.data;

  const admin = createAdminClient(); // service role: server only, after role check above
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } });
  if (error || !data.user) return { error: "Invite পাঠানো যায়নি: " + (error?.message ?? "অজানা সমস্যা") };

  const { error: linkErr } = await admin.rpc("link_institution_admin", {
    p_user: data.user.id, p_full_name: fullName, p_institution: institutionId, p_actor: me.id,
  });
  if (linkErr) {
    await admin.auth.admin.deleteUser(data.user.id); // undo: no half-created account
    return { error: "অ্যাকাউন্ট যুক্ত করা যায়নি, কিছু সংরক্ষিত হয়নি" };
  }
  revalidatePath(`/institutions/${institutionId}`);
  return { ok: `${email}-এ invite পাঠানো হয়েছে` };
}
