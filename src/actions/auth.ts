"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, homeFor } from "@/lib/auth";
import { loginSchema } from "@/lib/validators/auth";

export type LoginState = { error?: string };

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return { error: "Supabase কনফিগার করা নেই। .env.local পূরণ করুন।" };
  }
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "ইমেইল বা পাসওয়ার্ড ভুল" };
  const profile = await getSessionProfile();
  if (!profile) {
    await supabase.auth.signOut();
    return { error: "এই অ্যাকাউন্টের কোনো সক্রিয় প্রোফাইল নেই" };
  }
  if (profile.role === "institution_admin" && !profile.institutionId) {
    await supabase.auth.signOut();
    return { error: "আপনার অ্যাকাউন্টে কোনো সক্রিয় প্রতিষ্ঠান যুক্ত নেই। Super Admin-এর সাথে যোগাযোগ করুন।" };
  }
  redirect(homeFor(profile.role));
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
