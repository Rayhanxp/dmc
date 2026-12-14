"use server";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { LOCALE_COOKIE, isLocale } from "@/i18n/config";
import { branded, type ActionResult } from "@/i18n/msg";

/**
 * Switch the interface language. Always writes the cookie (so the login page matches); when signed in, also
 * saves it to profiles.preferred_language via set_my_language(), so the choice follows the user to other devices.
 */
export async function setLanguage(lang: string): Promise<ActionResult> {
  if (!isLocale(lang)) return {};
  (await cookies()).set(LOCALE_COOKIE, lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return {};
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return {};
  const { error } = await supabase.rpc("set_my_language", { p_lang: lang });
  if (error) {
    // Report it: when signed in the profile value wins, so a failed save means the page would not change.
    const t = branded(await getTranslations({ locale: lang, namespace: "language" }));
    return { error: t("saveError") };
  }
  return {};
}
