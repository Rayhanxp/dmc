"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { createAdminAccount, createAdminError, logLink } from "@/lib/admin-invite";
import { adminActiveSchema, inviteAnyAdminSchema } from "@/lib/validators/institution";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodMessage } from "@/i18n/zod";
import type { LinkActionResult } from "./institutions";

// Admin management (6b). Super Admin only; the service-role client is created only after that check and only here on
// the server. No password is ever stored or shown: invites and resets are one-time links (or Supabase's email).

/** Invite an Institution Admin (needs an institution) or a Super Admin (needs the second confirmation). */
export async function inviteAdmin(_: LinkActionResult, fd: FormData): Promise<LinkActionResult> {
  const me = await requireRole("super_admin");
  const t = branded(await getTranslations("admins"));
  const values = { fullName: String(fd.get("fullName") ?? "").slice(0, 100), email: String(fd.get("email") ?? "").slice(0, 200) };
  const parsed = inviteAnyAdminSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error), values };
  const { role, institutionId, fullName, email } = parsed.data;
  const r = await createAdminAccount(createAdminClient(), { role, institutionId, fullName, email, actorId: me.id });
  if (!r.ok) return { error: await createAdminError(r), values };
  revalidatePath("/admins");
  if (institutionId) revalidatePath(`/institutions/${institutionId}`);
  if (r.emailed) return { ok: t("emailed", { email: email ?? "" }), emailed: true, email, loginId: r.loginId ?? undefined };
  if (!(await logLink(await createClient(), r.userId, "invite"))) return { error: t("auditFailed") };
  return { ok: t("added", { who: r.loginId ?? fullName }), link: r.link, email, loginId: r.loginId ?? undefined, name: fullName, kind: "invite" };
}

export type ActiveResult = ActionResult & { warning?: Msg };

/**
 * Deactivate or reactivate an admin. set_admin_active (031) decides and audits: never oneself, never the last active Super
 * Admin (row locks, safe when two Super Admins act at once). Then the account is banned / unbanned in Supabase Auth so
 * a deactivated admin cannot sign in at all (the app also signs out inactive profiles on every request). If only the ban
 * step fails, the change stands and a warning says so (never hidden).
 */
export async function setAdminActive(input: { userId: string; active: boolean; reason?: string }): Promise<ActiveResult> {
  const me = await requireRole("super_admin");
  const t = branded(await getTranslations("adminMgmt"));
  const parsed = adminActiveSchema.safeParse(input);
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const { userId, active, reason } = parsed.data;
  if (userId === me.id) return { error: t("err.notSelf") };
  const sb = await createClient();
  const { error } = await sb.rpc("set_admin_active", { p_user: userId, p_active: active, p_reason: reason ?? null });
  if (error) {
    const known = (["not_self", "last_super_admin", "no_change", "not_an_admin"] as const).find((k) => error.message.includes(k));
    if (!known) console.error("set_admin_active failed:", error.code, error.message);
    return { error: known === "not_self" ? t("err.notSelf") : known === "last_super_admin" ? t("err.lastSuper")
      : known === "no_change" ? t("err.noChange") : known === "not_an_admin" ? t("err.notAdmin") : t("err.failed") };
  }
  revalidatePath("/admins");
  const { error: banErr } = await createAdminClient().auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
  if (banErr) {
    console.error("auth ban/unban failed:", banErr.message);
    return { ok: active ? t("reactivated") : t("deactivated"), warning: active ? t("unbanFailed") : t("banFailed") };
  }
  return { ok: active ? t("reactivated") : t("deactivated") };
}
