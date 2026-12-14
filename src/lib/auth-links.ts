// Pure helpers for the in-app auth links (Phase 2, Option A). No server-only imports: unit-tested directly.

export const LINK_TYPES = ["invite", "recovery"] as const;
export type LinkType = (typeof LINK_TYPES)[number];
export const isLinkType = (v: unknown): v is LinkType => typeof v === "string" && (LINK_TYPES as readonly string[]).includes(v);

/** Where a verified link leads. Decided by the type only — never by a URL parameter (no open redirect). */
export function destinationFor(type: LinkType): "/set-password" | "/reset-password" {
  return type === "invite" ? "/set-password" : "/reset-password";
}

export type LinkErrorReason = "expired" | "invalid" | "rate_limited";
export const LINK_ERROR_REASONS: readonly LinkErrorReason[] = ["expired", "invalid", "rate_limited"];

/**
 * Map a verifyOtp error to what the user is told. Supabase reports an expired link and an already-used
 * (or replaced) link with the same code, otp_expired, so they cannot be told apart: both are "expired".
 */
export function linkErrorReason(err: { code?: string; status?: number } | null | undefined): LinkErrorReason {
  if (!err) return "invalid";
  if (err.status === 429 || err.code === "over_request_rate_limit" || err.code === "over_email_send_rate_limit") return "rate_limited";
  if (err.code === "otp_expired") return "expired";
  return "invalid";
}

/** NEXT_PUBLIC_SITE_URL must be an absolute http(s) URL; the trailing slash is dropped. null = misconfigured. */
export function normalizeSiteUrl(raw: string | undefined | null): string | null {
  const v = raw?.trim();
  if (!v) return null;
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.search || u.hash || u.username || u.password) return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

/** Our own link (Supabase's action_link is not used): the token is verified by /auth/confirm on a button press. */
export function confirmUrl(siteUrl: string, tokenHash: string, type: LinkType): string {
  const q = new URLSearchParams({ token_hash: tokenHash, type });
  return `${siteUrl}/auth/confirm?${q.toString()}`;
}

/** Email delivery mode. "link" (default): the Super Admin shares links; "smtp": Supabase sends email too. */
export type EmailMode = "link" | "smtp";
export const emailMode = (raw: string | undefined): EmailMode => (raw?.trim().toLowerCase() === "smtp" ? "smtp" : "link");

/** Cookie set right after a recovery link is verified; /reset-password requires it (value = user id). */
export const RECOVERY_COOKIE = "kosh-recovery";
export const RECOVERY_COOKIE_MAX_AGE = 30 * 60;
