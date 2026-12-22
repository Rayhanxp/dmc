import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getTranslations } from "next-intl/server";
import { branded, type Msg } from "@/i18n/msg";
import { currentEmailMode, generateAuthLink, type LinkResult } from "@/lib/auth-link-server";
import { newSyntheticEmail } from "@/lib/login-id";

/**
 * Create an admin's account and profile (shared by the institution page's "Add admin" and Admin management, 6b).
 * `admin` is the service-role client: callers create it only after their Super Admin role check. Link mode: returns the
 * one-time invite link (never stored). SMTP mode: Supabase emails it. If linking the profile fails, the half-created auth
 * user is deleted again. The profile functions (link_institution_admin / link_super_admin) write the audit row.
 */
export type CreateAdminResult =
  | { ok: true; userId: string; link?: string; emailed: boolean; loginId: string | null }
  | { ok: false; reason: "email_exists" | "email_failed" | "link" | "profile"; link?: Extract<LinkResult, { ok: false }> };

export async function createAdminAccount(admin: SupabaseClient, input: {
  role: "institution_admin" | "super_admin"; institutionId?: string; fullName: string; email?: string; actorId: string;
}): Promise<CreateAdminResult> {
  // 6g: no email → a hidden synthetic Auth email, and always a link (never an email to an address that cannot receive it).
  const smtp = !!input.email && currentEmailMode() === "smtp";
  const authEmail = input.email ?? newSyntheticEmail(crypto.getRandomValues(new Uint8Array(8)));
  let userId: string, link: string | undefined;
  if (smtp) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(authEmail, { data: { full_name: input.fullName } });
    if (error || !data.user) {
      if (error?.code === "email_exists") return { ok: false, reason: "email_exists" };
      console.error("inviteUserByEmail failed:", error?.code, error?.message);
      return { ok: false, reason: "email_failed" };
    }
    userId = data.user.id;
  } else {
    const r = await generateAuthLink(admin, authEmail, "invite", { full_name: input.fullName });
    if (!r.ok) return { ok: false, reason: "link", link: r };
    userId = r.userId; link = r.url;
  }
  const { error } = input.role === "super_admin"
    ? await admin.rpc("link_super_admin", { p_user: userId, p_full_name: input.fullName, p_actor: input.actorId })
    : await admin.rpc("link_institution_admin", { p_user: userId, p_full_name: input.fullName, p_institution: input.institutionId, p_actor: input.actorId });
  if (error) {
    console.error(`${input.role === "super_admin" ? "link_super_admin" : "link_institution_admin"} failed:`, error.message);
    const { error: delErr } = await admin.auth.admin.deleteUser(userId); // undo: no half-created account
    if (delErr) console.error("cleanup deleteUser failed:", delErr.message);
    return { ok: false, reason: "profile" };
  }
  // The login ID was assigned by the database while linking (037); read it back to show it with the link.
  const { data: p, error: idErr } = await admin.from("profiles").select("login_id").eq("id", userId).maybeSingle();
  if (idErr) console.error("login_id read-back failed:", idErr.message);
  return { ok: true, userId, link, emailed: smtp, loginId: (p?.login_id as string | null) ?? null };
}

/** The user-facing message for a failed link (site URL missing, email taken, other). */
export async function linkError(r: Extract<LinkResult, { ok: false }>): Promise<Msg> {
  const t = branded(await getTranslations("admins"));
  return r.reason === "site_url" ? t("siteUrlMissing") : r.reason === "email_exists" ? t("emailExists") : t("linkFailed");
}

/** The user-facing message for a failed createAdminAccount. */
export async function createAdminError(r: Extract<CreateAdminResult, { ok: false }>): Promise<Msg> {
  const t = branded(await getTranslations("admins"));
  if (r.reason === "link" && r.link) return linkError(r.link);
  return r.reason === "email_exists" ? t("emailExists") : r.reason === "email_failed" ? t("emailFailed") : t("addFailed");
}

/** Record that a link was made (audited) before it is shown. No audit row → the link is not shown. */
export async function logLink(sb: SupabaseClient, userId: string, kind: "invite" | "recovery"): Promise<boolean> {
  const { error } = await sb.rpc("log_auth_link", { p_user: userId, p_kind: kind });
  if (error) console.error("log_auth_link failed:", error.message);
  return !error;
}
