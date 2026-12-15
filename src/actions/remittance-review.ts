"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { branded, type ActionResult } from "@/i18n/msg";

const schema = z.object({
  id: z.string().uuid(),
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
}).refine((v) => v.approve || (v.note?.length ?? 0) >= 3, { path: ["note"] });

/** Approve or reject one remittance submission (Super Admin). Goes through review_remittance() — audited, final. */
export async function reviewSubmission(input: { id: string; approve: boolean; note?: string }): Promise<ActionResult> {
  await requireRole("super_admin");
  const t = branded(await getTranslations("payments.review"));
  const p = schema.safeParse(input);
  if (!p.success) return { error: p.error.issues.some((i) => i.path[0] === "note") ? t("noteRequired") : t("badRequest") };
  const { error } = await (await createClient()).rpc("review_remittance", {
    p_id: p.data.id, p_approve: p.data.approve, p_note: p.data.note ?? "",
  });
  if (error) {
    const known = ["not_pending", "note_required", "submission_not_found"].find((k) => error.message.includes(k));
    if (!known) console.error("review_remittance failed:", error.code, error.message);
    return { error: known === "not_pending" ? t("notPending") : known === "note_required" ? t("noteRequired")
      : known === "submission_not_found" ? t("notFound") : t("failed") };
  }
  revalidatePath("/payments"); revalidatePath("/overview"); revalidatePath("/institutions");
  return { ok: p.data.approve ? t("approvedToast") : t("rejectedToast") };
}
