"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { generateAuthLink } from "@/lib/auth-link-server";
import { contactEmail } from "@/lib/login-id";
import { createAdminAccount, createAdminError, linkError, logLink as logAuthLink } from "@/lib/admin-invite";
import type { LinkType } from "@/lib/auth-links";
import { adminTargetSchema, institutionInfoSchema, institutionSchema, institutionStatusSchema, inviteAdminSchema } from "@/lib/validators/institution";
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
    // 035: the code's number (001–099) is the first part of every student ID, so two institutions never share it.
    if (/institution_number_unavailable/.test(error.message)) return { error: t("fixFields"), fields: { code: t("codeNumberTaken") }, values: echo(fd) };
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
/** email = the admin's contact email (never the hidden synthetic one); loginId = the ID they sign in with (6g). */
export type LinkActionResult = ActionResult & { link?: string; email?: string; loginId?: string; name?: string; kind?: LinkType; emailed?: boolean;
  values?: { fullName: string; email: string } };

/** Audited before the link is shown (no audit row → no link). */
const logLink = async (userId: string, kind: LinkType) => logAuthLink(await createClient(), userId, kind);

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
  const r = await createAdminAccount(admin, { role: "institution_admin", institutionId, fullName, email, actorId: me.id });
  if (!r.ok) return { error: await createAdminError(r) };
  revalidatePath(`/institutions/${institutionId}`);
  revalidatePath("/admins");
  if (r.emailed) return { ok: t("emailed", { email: email ?? "" }), emailed: true, email, loginId: r.loginId ?? undefined };
  if (!(await logLink(r.userId, "invite"))) return { error: t("auditFailed") };
  return { ok: t("added", { who: r.loginId ?? fullName }), link: r.link, email, loginId: r.loginId ?? undefined, name: fullName, kind: "invite" };
}

/**
 * A fresh link for an existing admin (Institution Admin, or since 6b another Super Admin; never oneself: one's own
 * password is changed in Settings). The previous link of the same kind stops working.
 * - Password never chosen: an invite link, or — if the invite was already opened (email confirmed) — a recovery
 *   link; either way the admin ends up choosing a password.
 * - Password already set: a recovery (reset) link.
 */
export async function newAdminLink(_: LinkActionResult, fd: FormData): Promise<LinkActionResult> {
  const me = await requireRole("super_admin");
  const t = branded(await getTranslations("admins"));
  const parsed = adminTargetSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const { userId } = parsed.data;

  const supabase = await createClient();
  const { data: target, error: pErr } = await supabase.from("profiles")
    .select("role, is_active, password_set_at, login_id, full_name, institution_admins(institution_id)").eq("id", userId).maybeSingle();
  if (pErr) throw new Error(`profile lookup failed: ${pErr.message}`);
  if (!target || (target.role !== "institution_admin" && target.role !== "super_admin") || userId === me.id) return { error: t("notAnAdmin") };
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
  revalidatePath("/admins");
  return { ok: t("linkReady"), link: r.url, email: contactEmail(u.user.email) ?? undefined, loginId: target.login_id ?? undefined,
    name: target.full_name, kind };
}

const INFO_ERRORS: Record<string, [field: string | null, key: string]> = {
  eiin_taken: ["eiin", "eiinTaken"], board_code_taken: ["boardCollegeCode", "boardCodeTaken"],
  invalid_eiin: ["eiin", "invalidEiin"], invalid_board_code: ["boardCollegeCode", "invalidBoardCode"],
  invalid_phone: ["phone", "invalidPhone"], invalid_year: ["establishedYear", "invalidYear"],
  name_required: ["name", "nameRequired"], address_required: ["address", "addressRequired"],
  no_change: [null, "noChange"], not_found: [null, "notFound"], forbidden: [null, "forbidden"],
};

/**
 * Edit an institution's info (033 update_institution_info): Super Admin only; the code, status and logo are not
 * touched. The SQL function audits only the fields that changed. Field errors come back per field, like Add.
 */
export async function updateInstitutionInfo(_: InstitutionFormResult, fd: FormData): Promise<InstitutionFormResult> {
  await requireRole("super_admin");
  const t = branded(await getTranslations("institution"));
  const te = branded(await getTranslations("instEdit"));
  const parsed = institutionInfoSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: t("fixFields"), fields: await zodFieldMessages(parsed.error), values: echo(fd) };
  const d = parsed.data;
  const { error } = await (await createClient()).rpc("update_institution_info", {
    p_inst: d.id, p_name: d.name, p_name_bn: d.nameBn ?? null, p_address: d.address, p_phone: d.phone ?? null,
    p_eiin: d.eiin ?? null, p_board_code: d.boardCollegeCode ?? null, p_year: d.establishedYear ?? null,
  });
  if (error) {
    const code = Object.keys(INFO_ERRORS).find((k) => error.message.includes(k)) ?? (error.code === "42501" ? "forbidden" : null);
    if (code) {
      const [field, key] = INFO_ERRORS[code];
      const msg = key === "eiinTaken" || key === "boardCodeTaken" ? t(key) : te(`errors.${key}` as "errors.failed");
      return field ? { error: t("fixFields"), fields: { [field]: msg }, values: echo(fd) } : { error: msg, values: echo(fd) };
    }
    console.error("update_institution_info failed:", error.code, error.message);
    return { error: te("errors.failed"), values: echo(fd) };
  }
  revalidatePath(`/institutions/${d.id}`);
  revalidatePath("/institutions");
  revalidatePath("/overview");
  return { ok: te("saved") };
}
