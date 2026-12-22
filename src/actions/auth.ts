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
import { loginPrepare, loginRecord, LoginSetupError } from "@/lib/login-guard";
import { isEmailLogin, normalizeLogin, SYNTHETIC_EMAIL_DOMAIN } from "@/lib/login-id";

/** Signed in with when the ID has no active account: never exists, so Supabase answers "invalid credentials". */
const NO_SUCH_ACCOUNT = `no-such-account@${SYNTHETIC_EMAIL_DOMAIN}`;

/** `setup`: the server is not set up (missing env), shown as its own message, never as "wrong ID or password". */
export type LoginState = ActionResult & { setup?: boolean };

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  const t = branded(await getTranslations("auth"));
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return { error: t("notConfigured"), setup: true };
  }
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const login = normalizeLogin(parsed.data.login);
  // Email sign-in stays on during the transition; AUTH_LOGIN_EMAIL=off turns it off without a code change.
  if (isEmailLogin(login) && process.env.AUTH_LOGIN_EMAIL === "off") return { error: t("invalidCredentials") };

  let prep;
  try {
    prep = await loginPrepare(login);
  } catch (e) {
    console.error(e instanceof LoginSetupError ? e.message : `login lookup failed: ${(e as Error).message}`);
    return e instanceof LoginSetupError ? { error: t("loginSetup"), setup: true } : { error: t("loginFailed") };
  }
  if (!prep.allowed) return { error: t("tooManyAttempts") };

  // Unknown ID, deactivated admin, wrong password: the same call and the same answer (no hint which one it was).
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: prep.email ?? NO_SUCH_ACCOUNT, password: parsed.data.password });
  await loginRecord(login, prep.ipHash, !error);
  if (error) {
    if (error.status === 429) return { error: t("tooManyAttempts") };
    if (error.status !== 400) console.error("sign-in error:", error.status, error.code ?? "");
    return { error: t("invalidCredentials") };
  }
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
