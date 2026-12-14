"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { currentEmailMode, generateAuthLink, type LinkResult } from "@/lib/auth-link-server";
import type { LinkType } from "@/lib/auth-links";
import { adminTargetSchema, institutionSchema, institutionStatusSchema, inviteAdminSchema } from "@/lib/validators/institution";
import { branded, type ActionResult, type Msg } from "@/i18n/msg";
import { zodFieldMessages, zodMessage } from "@/i18n/zod";

/** Legacy form state, still used by Phase 5 actions. Migrated actions return ActionResult. */
export type FormState = { error?: string; ok?: string };

/** Result of the Add institution form: one message per field where it applies, plus a form-level error. */
export type InstitutionFormResult = ActionResult & { fields?: Record<string, Msg>; values?: Record<string, string> };
const FORM_KEYS = ["name", "nameBn", "code", "phone", "address", "eiin", "boardCollegeCode", "establishedYear"] as const;
/** What was typed, sent back with an error so the form keeps it (React resets a form after its action). */
const echo = (fd: FormData) => Object.fromEntries(FORM_KEYS.map((k) => [k, String(fd.get(k) ?? "").slice(0, 200)]));

export async function createInstitution(_: InstitutionFormResult, fd: FormData): Promise<InstitutionFormResult> {
  await requireRole("super_admin");
  const t = branded(await getTranslations("institution"));
  const parsed = institutionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: t("fixFields"), fields: await zodFieldMessages(parsed.error), values: echo(fd) };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_institution", {
    p_name: parsed.data.name, p_code: parsed.data.code, p_address: parsed.data.address,
    p_name_bn: parsed.data.nameBn ?? null, p_phone: parsed.data.phone ?? null, p_eiin: parsed.data.eiin ?? null,
    p_board_college_code: parsed.data.boardCollegeCode ?? null, p_established_year: parsed.data.establishedYear ?? null,
  });
  if (error) {
    if (error.code === "23505") {
      const [field, msg] = /eiin/.test(error.message) ? ["eiin", t("eiinTaken")]
        : /board_code/.test(error.message) ? ["boardCollegeCode", t("boardCodeTaken")] : ["code", t("codeTaken")];
      return { error: t("fixFields"), fields: { [field]: msg }, values: echo(fd) };
    }
    console.error("create_institution failed:", error.code, error.message);
    return { error: t("createFailed"), values: echo(fd) };
  }
  revalidatePath("/institutions");
  revalidatePath("/overview");
  redirect(`/institutions/${data}?created=1`);
}

/** Activate or deactivate an institution, with an optional reason (audited by set_institution_status). */
export async function changeInstitutionStatus(input: { id: string; status: "active" | "inactive"; reason?: string }): Promise<ActionResult> {
  await requireRole("super_admin");
  const t = branded(await getTranslations("institution"));
  const parsed = institutionStatusSchema.safeParse(input);
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_institution_status", {
    p_id: parsed.data.id, p_status: parsed.data.status, p_reason: parsed.data.reason ?? null,
  });
  if (error) {
    console.error("set_institution_status failed:", error.code, error.message);
    return { error: t("statusFailed") };
  }
  revalidatePath(`/institutions/${parsed.data.id}`);
  revalidatePath("/institutions");
  revalidatePath("/overview");
  return { ok: parsed.data.status === "active" ? t("activated") : t("deactivated") };
}

/** Result of an admin-link action. `link` is shown once and never stored. */
export type LinkActionResult = ActionResult & { link?: string; email?: string; kind?: LinkType; emailed?: boolean; values?: { fullName: string; email: string } };

async function linkError(r: Extract<LinkResult, { ok: false }>): Promise<Msg> {
  const t = branded(await getTranslations("admins"));
  return r.reason === "site_url" ? t("siteUrlMissing") : r.reason === "email_exists" ? t("emailExists") : t("linkFailed");
}

/** Record that a link was made (audited) before it is shown. No audit row → the link is not shown. */
async function logLink(userId: string, kind: LinkType): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("log_auth_link", { p_user: userId, p_kind: kind });
  if (error) console.error("log_auth_link failed:", error.message);
  return !error;
}

/** Add an Institution Admin. Link mode: returns a one-time invite link. SMTP mode: Supabase emails it.
 *  On an error the typed name and email come back, so the form keeps them (React resets a form after its action). */
export async function addAdmin(prev: LinkActionResult, fd: FormData): Promise<LinkActionResult> {
  const r = await addAdminStep(prev, fd);
  return r.error ? { ...r, values: { fullName: String(fd.get("fullName") ?? "").slice(0, 100), email: String(fd.get("email") ?? "").slice(0, 200) } } : r;
}

async function addAdminStep(_: LinkActionResult, fd: FormData): Promise<LinkActionResult> {
  const me = await requireRole("super_admin");
  const t = branded(await getTranslations("admins"));
  const parsed = inviteAdminSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const { institutionId, fullName, email } = parsed.data;
  const admin = createAdminClient(); // service role: server only, after the role check above
  const smtp = currentEmailMode() === "smtp";

  let userId: string, link: string | undefined;
  if (smtp) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } });
    if (error || !data.user) {
      if (error?.code === "email_exists") return { error: t("emailExists") };
      console.error("inviteUserByEmail failed:", error?.code, error?.message);
      return { error: t("emailFailed") };
    }
    userId = data.user.id;
  } else {
    const r = await generateAuthLink(admin, email, "invite", { full_name: fullName });
    if (!r.ok) return { error: await linkError(r) };
    userId = r.userId; link = r.url;
  }

  const { error: linkErr } = await admin.rpc("link_institution_admin", {
    p_user: userId, p_full_name: fullName, p_institution: institutionId, p_actor: me.id,
  });
  if (linkErr) {
    console.error("link_institution_admin failed:", linkErr.message);
    const { error: delErr } = await admin.auth.admin.deleteUser(userId); // undo: no half-created account
    if (delErr) console.error("cleanup deleteUser failed:", delErr.message);
    return { error: t("addFailed") };
  }
  revalidatePath(`/institutions/${institutionId}`);
  if (smtp) return { ok: t("emailed", { email }), emailed: true, email };
  if (!(await logLink(userId, "invite"))) return { error: t("auditFailed") };
  return { ok: t("added", { email }), link, email, kind: "invite" };
}

/**
 * A fresh link for an existing Institution Admin. The previous link of the same kind stops working.
 * - Password never chosen: an invite link, or — if the invite was already opened (email confirmed) — a recovery
 *   link; either way the admin ends up choosing a password.
 * - Password already set: a recovery (reset) link.
 */
export async function newAdminLink(_: LinkActionResult, fd: FormData): Promise<LinkActionResult> {
  await requireRole("super_admin");
  const t = branded(await getTranslations("admins"));
  const parsed = adminTargetSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const { userId } = parsed.data;

  const supabase = await createClient();
  const { data: target, error: pErr } = await supabase.from("profiles")
    .select("role, is_active, password_set_at, institution_admins(institution_id)").eq("id", userId).maybeSingle();
  if (pErr) throw new Error(`profile lookup failed: ${pErr.message}`);
  if (!target || target.role !== "institution_admin") return { error: t("notAnAdmin") };
  if (!target.is_active) return { error: t("inactiveAdmin") };

  const admin = createAdminClient();
  const { data: u, error: uErr } = await admin.auth.admin.getUserById(userId);
  if (uErr || !u.user?.email) { console.error("getUserById failed:", uErr?.message); return { error: t("linkFailed") }; }
  const kind: LinkType = !target.password_set_at && !u.user.email_confirmed_at ? "invite" : "recovery";

  const r = await generateAuthLink(admin, u.user.email, kind);
  if (!r.ok) return { error: await linkError(r) };
  if (!(await logLink(userId, kind))) return { error: t("auditFailed") };
  const inst = (target.institution_admins as unknown as { institution_id: string } | null)?.institution_id;
  if (inst) revalidatePath(`/institutions/${inst}`);
  return { ok: t("linkReady"), link: r.url, email: u.user.email, kind };
}
