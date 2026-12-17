"use server";
import { revalidatePath, revalidateTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { checkImage, MIME, type ImageRole } from "@/lib/media/image-check";
import { BUCKET, mediaPaths, type MediaTarget } from "@/lib/media/paths";
import { PLATFORM_TAG } from "@/lib/media/platform-tag";
import { branded, type ActionResult } from "@/i18n/msg";

// Photos and logos (migration 030). The browser has already cropped and compressed the image; here every file is
// checked again (type from its bytes, ≤ 150 KB, square, size per kind), stored under a new random name with the user's
// own session (so the Storage policies decide again), and only then the audited SQL function points the record at it
// and hands back the old files, which are deleted. Nothing here uses the service role key.
// 033 (6d): the CMS logo ("platform") is ONE file (no receipt PNG), Super Admin only, stored as platform/<uuid>.<ext>.

type Kind = "student" | "logo" | "avatar" | "platform";
const ROLES: Record<Kind, [ImageRole, ImageRole]> = { student: ["main", "thumb"], logo: ["logo", "logoPdf"], avatar: ["main", "thumb"], platform: ["logo", "logo"] };
const SECOND: Record<Kind, string | null> = { student: "thumb", logo: "pdf", avatar: "thumb", platform: null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function msgs() { return branded(await getTranslations("media")); }

function refresh(kind: Kind, id?: string) {
  if (kind === "student") {
    for (const p of ["/students", "/collect", "/audit"]) revalidatePath(p);
    if (id) revalidatePath(`/students/${id}`);
  } else {
    if (kind === "platform") revalidateTag(PLATFORM_TAG); // the cached CMS logo path (src/lib/media/platform.ts)
    revalidatePath("/", "layout"); // logo and profile picture appear in the shell of every page
  }
}

/** Who is asking, and the folder their file goes to. Null = not allowed (the SQL function would refuse anyway). */
async function targetFor(kind: Kind, id: string | null): Promise<MediaTarget | null> {
  const me = await getSessionProfile();
  if (!me || !me.passwordSetAt) return null;
  if (kind === "avatar") return { kind: "avatar", userId: me.id };
  if (kind === "platform") return me.role === "super_admin" ? { kind: "platform" } : null;
  if (kind === "student") {
    if (me.role !== "institution_admin" || !me.institutionId || !id || !UUID.test(id)) return null;
    return { kind: "student", institutionId: me.institutionId, studentId: id };
  }
  // logo: the Super Admin names the institution; an Institution Admin always gets their own
  if (me.role === "institution_admin") return me.institutionId ? { kind: "logo", institutionId: me.institutionId } : null;
  return id && UUID.test(id) ? { kind: "logo", institutionId: id } : null;
}

async function dbError(error: { code?: string; message: string }, op: string): Promise<ActionResult> {
  const t = await msgs();
  const m = error.message;
  if (error.code === "42501" || /forbidden|row-level security|Unauthorized/i.test(m)) return { error: t("errors.forbidden") };
  if (/not_found/.test(m)) return { error: t("errors.notFound") };
  if (/no_photo/.test(m)) return { error: t("errors.noPhoto") };
  console.error(`${op} failed:`, error.code, m);
  return { error: t("errors.failed") };
}

/** Delete files that are no longer used. A failure is logged, not shown: the record is already right, and the
 *  orphan is found by scripts/media-cleanup.mjs. */
async function removeFiles(sb: Awaited<ReturnType<typeof createClient>>, paths: string[], op: string) {
  if (!paths.length) return;
  const { error } = await sb.storage.from(BUCKET).remove(paths);
  if (error) console.error(`${op}: old files not deleted (cleanup script will find them):`, paths.join(", "), error.message);
}

async function upload(kind: Kind, fd: FormData): Promise<ActionResult> {
  const t = await msgs();
  const target = await targetFor(kind, (fd.get("id") as string | null) || null);
  if (!target) return { error: t("errors.forbidden") };
  const secondName = SECOND[kind];
  const main = fd.get("main"), second = secondName ? fd.get(secondName) : main;
  if (!(main instanceof Blob) || !(second instanceof Blob)) return { error: t("errors.missing") };
  const [b1, b2] = await Promise.all([main.arrayBuffer(), second.arrayBuffer()]).then((x) => x.map((a) => new Uint8Array(a)));
  const [r1, r2] = [checkImage(b1, ROLES[kind][0]), checkImage(b2, ROLES[kind][1])];
  for (const r of [r1, r2]) if (!r.ok) return { error: t(r.error === "too_large" ? "errors.tooLarge" : r.error === "wrong_type" ? "errors.wrongType" : "errors.badSize") };
  if (!r1.ok || !r2.ok) return { error: t("errors.failed") };

  const sb = await createClient();
  const paths = mediaPaths(target, r1.kind, r2.kind);
  const files = paths.second ? [[paths.main, b1, r1.kind], [paths.second, b2, r2.kind]] as const : [[paths.main, b1, r1.kind]] as const;
  const store = sb.storage.from(BUCKET);
  const ups = await Promise.all(files.map(([path, bytes, k]) => store.upload(path, bytes, { contentType: MIME[k], upsert: false, cacheControl: "3600" })));
  const all = files.map(([path]) => path);
  const upErr = ups.find((u) => u.error)?.error;
  if (upErr) {
    await removeFiles(sb, all.filter((_, i) => !ups[i].error), `${kind} upload rollback`);
    if (/row-level security|Unauthorized|403/i.test(upErr.message)) return { error: t("errors.forbidden") };
    if (/maximum allowed size|too large|413/i.test(upErr.message)) return { error: t("errors.tooLarge") };
    if (/mime type|invalid_mime/i.test(upErr.message)) return { error: t("errors.wrongType") };
    console.error(`${kind} upload failed:`, upErr.message);
    return { error: t("errors.uploadFailed") };
  }

  const rpc = target.kind === "student" ? sb.rpc("set_student_photo", { p_student: target.studentId, p_path: paths.main, p_thumb: paths.second })
    : target.kind === "logo" ? sb.rpc("set_institution_logo", { p_inst: target.institutionId, p_path: paths.main, p_pdf: paths.second })
    : target.kind === "platform" ? sb.rpc("set_platform_logo", { p_path: paths.main })
    : sb.rpc("set_my_avatar", { p_path: paths.main, p_thumb: paths.second });
  const { data, error } = await rpc;
  if (error) {
    await removeFiles(sb, all, `${kind} set rollback`);
    return dbError(error, `set ${kind}`);
  }
  await removeFiles(sb, ((data as { old?: string[] } | null)?.old ?? []), `${kind} replace`);
  refresh(kind, target.kind === "student" ? target.studentId : undefined);
  return { ok: t("saved") };
}

async function clear(kind: Kind, id: string | null): Promise<ActionResult> {
  const t = await msgs();
  const target = await targetFor(kind, id);
  if (!target) return { error: t("errors.forbidden") };
  const sb = await createClient();
  const { data, error } = target.kind === "student" ? await sb.rpc("clear_student_photo", { p_student: target.studentId })
    : target.kind === "logo" ? await sb.rpc("clear_institution_logo", { p_inst: target.institutionId })
    : target.kind === "platform" ? await sb.rpc("clear_platform_logo")
    : await sb.rpc("clear_my_avatar");
  if (error) return dbError(error, `clear ${kind}`);
  await removeFiles(sb, ((data as { old?: string[] } | null)?.old ?? []), `${kind} remove`);
  refresh(kind, target.kind === "student" ? target.studentId : undefined);
  return { ok: t("removed") };
}

/** Form fields: id (student id), main (512 px), thumb (96 px). */
export async function uploadStudentPhoto(fd: FormData): Promise<ActionResult> { return upload("student", fd); }
export async function removeStudentPhoto(studentId: string): Promise<ActionResult> { return clear("student", studentId); }
/** Form fields: id (institution; ignored for an Institution Admin), main (256 px), pdf (128 px PNG). */
export async function uploadInstitutionLogo(fd: FormData): Promise<ActionResult> { return upload("logo", fd); }
export async function removeInstitutionLogo(institutionId: string | null): Promise<ActionResult> { return clear("logo", institutionId); }
/** Form fields: main (512 px), thumb (96 px). */
export async function uploadMyAvatar(fd: FormData): Promise<ActionResult> { return upload("avatar", fd); }
export async function removeMyAvatar(): Promise<ActionResult> { return clear("avatar", null); }
/** 033 (6d): the CMS logo (Super Admin only). Form field: main (≤ 256 px WebP/JPEG); one file, no receipt PNG. */
export async function uploadPlatformLogo(fd: FormData): Promise<ActionResult> { return upload("platform", fd); }
export async function removePlatformLogo(): Promise<ActionResult> { return clear("platform", null); }
