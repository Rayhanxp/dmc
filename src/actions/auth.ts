"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, homeFor } from "@/lib/auth";
import { loginSchema } from "@/lib/validators/auth";
import { LOCALE_COOKIE, isLocale } from "@/i18n/config";
import { branded, type ActionResult } from "@/i18n/msg";
import { zodMessage } from "@/i18n/zod";

export type LoginState = ActionResult;

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  const t = branded(await getTranslations("auth"));
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return { error: t("notConfigured") };
  }
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: t("invalidCredentials") };
  const profile = await getSessionProfile();
  if (!profile) {
    await supabase.auth.signOut();
    return { error: t("noProfile") };
  }
  if (profile.role === "institution_admin" && !profile.institutionId) {
    await supabase.auth.signOut();
    return { error: t("noInstitution") };
  }
  await syncLanguage(profile.preferredLanguage);
  redirect(homeFor(profile.role));
}

/**
 * Language at login: a saved profile choice wins and is copied to the cookie (same language on this device).
 * With nothing saved yet, the language picked on the login page is saved to the profile. A failed save is
 * not a login failure — the cookie still holds the choice — so it is only logged.
 */
async function syncLanguage(saved: string | null) {
  const jar = await cookies();
  if (isLocale(saved)) {
    jar.set(LOCALE_COOKIE, saved, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return;
  }
  const current = await getLocale();
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_language", { p_lang: current });
  if (error) console.error("set_my_language at login failed:", error.message);
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
