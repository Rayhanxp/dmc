"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_COOKIE, RECOVERY_COOKIE_MAX_AGE, destinationFor, isLinkType, linkErrorReason } from "@/lib/auth-links";

/**
 * Step 2 of an invite / reset link: runs only when the person presses "Continue" (POST), never on the GET that
 * link previews and mail scanners make — those would otherwise use up the one-time token.
 */
export async function confirmLink(formData: FormData) {
  const tokenHash = String(formData.get("token_hash") ?? "");
  const type = formData.get("type");
  if (!tokenHash || !isLinkType(type)) redirect("/auth/link-error?reason=invalid");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.user) {
    if (error && linkErrorReason(error) === "invalid") console.error("verifyOtp failed:", error.code, error.status, error.message);
    redirect(`/auth/link-error?reason=${linkErrorReason(error)}`);
  }

  // The account must still be allowed in (deactivated admin, or institution switched off).
  const { data: profile, error: pErr } = await supabase.from("profiles").select("role, is_active").eq("id", data.user.id).maybeSingle();
  if (pErr) throw new Error(`profile lookup failed: ${pErr.message}`);
  if (!profile || !profile.is_active) redirect("/auth/signout?reason=inactive");
  if (profile.role === "institution_admin") {
    const { data: inst } = await supabase.rpc("my_institution_id");
    if (!inst) redirect("/auth/signout?reason=no_institution");
  }

  if (type === "recovery") {
    // /reset-password lets the user choose a password without the old one, so it is only open right after a
    // verified recovery link (this cookie, bound to the user, short-lived) — not to any signed-in session.
    (await cookies()).set(RECOVERY_COOKIE, data.user.id, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: RECOVERY_COOKIE_MAX_AGE,
    });
  }
  redirect(destinationFor(type));
}
