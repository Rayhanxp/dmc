"use server";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { reviewSubmissionSchema } from "@/lib/validators/remittance";
import { branded, type ActionResult } from "@/i18n/msg";
import { zodMessage } from "@/i18n/zod";

/** Approve or reject a payment submission through review_remittance() (SECURITY DEFINER, audited, final). */
export async function reviewSubmission(input: { id: string; approve: boolean; note?: string }): Promise<ActionResult> {
  await requireRole("super_admin");
  const t = branded(await getTranslations("payments.review"));
  const parsed = reviewSubmissionSchema.safeParse(input);
  if (!parsed.success) return { error: await zodMessage(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_remittance", {
    p_id: parsed.data.id, p_approve: parsed.data.approve, p_note: parsed.data.note ?? "",
  });
  if (error) {
    if (/not_pending/.test(error.message)) return { error: t("notPending") };
    if (/note_required/.test(error.message)) return { error: t("reasonRequired") };
    if (/submission_not_found/.test(error.message)) return { error: t("notFound") };
    // Migration 016: the balance is re-checked at approval, inside the institution lock.
    if (/insufficient_balance_at_approval/.test(error.message)) return { error: t("notEnoughNow") };
    console.error("review_remittance failed:", error.code, error.message);
    return { error: t("failed") };
  }
  revalidatePath("/payments");
  revalidatePath("/overview");
  revalidatePath("/institutions", "layout");
  return { ok: parsed.data.approve ? t("approved") : t("rejected") };
}
