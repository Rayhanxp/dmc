"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { myNameSchema } from "@/lib/validators/profile";
import { branded, type ActionResult } from "@/i18n/msg";

/**
 * Change one's own name (033 set_my_name): any active admin, only their own profile (the SQL function takes no user id;
 * it uses auth.uid()). Audited there as profile_rename {from, to}. Email and password are not touched.
 */
export async function setMyName(input: { fullName: string }): Promise<ActionResult> {
  const me = await requireSession();
  if (!me.passwordSetAt) redirect("/set-password");
  const t = branded(await getTranslations("profile.errors"));
  const parsed = myNameSchema.safeParse(input);
  if (!parsed.success) return { error: t("invalid") };
  const { error } = await (await createClient()).rpc("set_my_name", { p_full_name: parsed.data.fullName });
  if (error) {
    if (/invalid_name/.test(error.message)) return { error: t("invalid") };
    if (/no_change/.test(error.message)) return { error: t("noChange") };
    if (error.code === "42501" || /forbidden/.test(error.message)) return { error: t("forbidden") };
    console.error("set_my_name failed:", error.code, error.message);
    return { error: t("failed") };
  }
  // The name is in the shell (account menu) of every page.
  revalidatePath("/", "layout");
  return { ok: branded(await getTranslations("profile"))("saved") };
}
