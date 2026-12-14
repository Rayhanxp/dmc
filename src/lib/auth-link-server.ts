import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { confirmUrl, emailMode, normalizeSiteUrl, type EmailMode, type LinkType } from "@/lib/auth-links";

export const siteUrl = () => normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
export const currentEmailMode = (): EmailMode => emailMode(process.env.AUTH_EMAIL_MODE);

export type LinkResult =
  | { ok: true; userId: string; url: string }
  | { ok: false; reason: "site_url" | "email_exists" | "failed"; detail?: string };

/**
 * Create a one-time invite / recovery token WITHOUT sending email and turn it into our own /auth/confirm link.
 * `admin` must be the service-role client (server only, after the caller checked the Super Admin role).
 * Generating again for the same user and type replaces the previous token, so the older link stops working.
 */
export async function generateAuthLink(
  admin: SupabaseClient, email: string, type: LinkType, data?: Record<string, unknown>,
): Promise<LinkResult> {
  const site = siteUrl();
  if (!site) return { ok: false, reason: "site_url" };
  const res = type === "invite"
    ? await admin.auth.admin.generateLink({ type: "invite", email, options: { data } })
    : await admin.auth.admin.generateLink({ type: "recovery", email });
  if (res.error || !res.data.user || !res.data.properties?.hashed_token) {
    const code = res.error?.code;
    if (code === "email_exists" || code === "user_already_exists") return { ok: false, reason: "email_exists" };
    console.error("generateLink failed:", code, res.error?.status, res.error?.message);
    return { ok: false, reason: "failed", detail: res.error?.message };
  }
  return { ok: true, userId: res.data.user.id, url: confirmUrl(site, res.data.properties.hashed_token, type) };
}
