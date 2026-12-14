"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, homeFor } from "@/lib/auth";
import { RECOVERY_COOKIE } from "@/lib/auth-links";
import { currentEmailMode, siteUrl } from "@/lib/auth-link-server";
import { changePasswordSchema, emailOnlySchema, newPasswordSchema, PASSWORD_MIN } from "@/lib/validators/password";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodMessage } from "@/i18n/zod";

type Kind = "set" | "reset" | "changed";

/** Supabase errors from updateUser → a translated message. Unknown errors are logged and shown generically. */
async function updateError(err: { code?: string; message: string }): Promise<Msg> {
  const t = branded(await getTranslations());
  if (err.code === "same_password") return t("validation.passwordSame");
  if (err.code === "weak_password") return t("validation.passwordMin", { min: PASSWORD_MIN });
  if (err.code === "reauthentication_needed") return t("password.reauthNeeded");
  console.error("updateUser(password) failed:", err.code, err.message);
  return t("common.genericError");
}

/** Save the new password, then record it (audited). A failed record is reported, not hidden. */
async function save(password: string, kind: Kind): Promise<Msg | null> {
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return updateError(error);
  const { error: markErr } = await supabase.rpc("mark_password_set", { p_kind: kind });
  if (markErr) {
    console.error("mark_password_set failed:", markErr.message);
    return branded(await getTranslations("password"))("statusFailed");
  }
  return null;
}

/** First password for an invited admin (or the seeded Super Admin's temporary one). */
export async function setInitialPassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const t = branded(await getTranslations("password"));
  const me = await getSessionProfile();
  if (!me) return { error: t("sessionMissing") };
  if (me.passwordSetAt) redirect(homeFor(me.role));
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const err = await save(parsed.data.password, "set");
  if (err) return { error: err };
  redirect(homeFor(me.role));
}

/** New password after a verified recovery link. Other devices are signed out. */
export async function resetPassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const t = branded(await getTranslations("password"));
  const me = await getSessionProfile();
  const jar = await cookies();
  if (!me) return { error: t("sessionMissing") };
  if (jar.get(RECOVERY_COOKIE)?.value !== me.id) return { error: t("recoveryExpired") };
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const err = await save(parsed.data.password, "reset");
  if (err) return { error: err };
  jar.delete(RECOVERY_COOKIE);
  const supabase = await createClient();
  const { error: outErr } = await supabase.auth.signOut({ scope: "others" });
  if (outErr) console.error("signOut(others) after reset failed:", outErr.message);
  redirect(homeFor(me.role));
}

/** Settings → Security. The current password is checked by signing in with it. */
export async function changePassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const t = branded(await getTranslations("password"));
  const me = await getSessionProfile();
  if (!me?.email) return { error: t("sessionMissing") };
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const supabase = await createClient();
  const { error: authErr } = await supabase.auth.signInWithPassword({ email: me.email, password: parsed.data.current });
  if (authErr) return { error: authErr.status === 429 ? t("tooManyAttempts") : t("wrongCurrent") };
  const err = await save(parsed.data.password, "changed");
  if (err) return { error: err };
  if (parsed.data.signOutOthers === "on") {
    const { error: outErr } = await supabase.auth.signOut({ scope: "others" });
    if (outErr) { console.error("signOut(others) failed:", outErr.message); return { ok: t("changedOthersFailed") }; }
  }
  return { ok: t("changed") };
}

/**
 * Self-service reset email — only when AUTH_EMAIL_MODE=smtp. The answer is the same whether or not the
 * account exists (no account enumeration). In link mode the page shows no form at all.
 */
export async function requestPasswordReset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const t = branded(await getTranslations("forgot"));
  if (currentEmailMode() !== "smtp") return { error: t("notAvailable") };
  const parsed = emailOnlySchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const site = siteUrl();
  if (!site) { console.error("requestPasswordReset: NEXT_PUBLIC_SITE_URL missing or invalid"); return { error: branded(await getTranslations("common"))("genericError") }; }
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: `${site}/auth/confirm` });
  if (error?.status === 429) return { error: t("rateLimited") };
  if (error) console.error("resetPasswordForEmail failed:", error.code, error.message); // not shown: same answer either way
  return { ok: t("sent") };
}

/** Settings → Security: end every other session of this user. */
export async function signOutOtherDevices(): Promise<ActionResult> {
  const t = branded(await getTranslations("security"));
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "others" });
  if (error) { console.error("signOut(others) failed:", error.message); return { error: t("signOutFailed") }; }
  return { ok: t("signedOutOthers") };
}
