// Admin login ID helpers (phase 6g, migration 037). Pure functions, shared by the server action, the forms and tests.
// ID format: Institution Admin A + institution number (3 digits) + serial (2) → A00101; Super Admin S + serial → S01.

/** Hidden Auth email domain for admins who gave no email. `.invalid` is a reserved TLD: no mail can ever be delivered. */
export const SYNTHETIC_EMAIL_DOMAIN = "admin.cms.invalid";

/** The typed login as the database normalizes it (_login_key): email → lower case; ID → upper case, no spaces. */
export function normalizeLogin(raw: string): string {
  const s = raw.trim();
  return s.includes("@") ? s.toLowerCase() : s.replace(/\s+/g, "").toUpperCase();
}

export function isEmailLogin(raw: string): boolean {
  return raw.includes("@");
}

export function isLoginId(s: string): boolean {
  return /^(A[0-9]{5}|S[0-9]{2})$/.test(s);
}

export function isSyntheticEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith("@" + SYNTHETIC_EMAIL_DOMAIN);
}

/** A real contact email, or null for the hidden synthetic one (never shown to anyone). */
export function contactEmail(email: string | null | undefined): string | null {
  return email && !isSyntheticEmail(email) ? email : null;
}

/** A fresh hidden Auth email: random, so it is known before the ID is assigned and never collides. */
export function newSyntheticEmail(random: Uint8Array): string {
  const hex = Array.from(random.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  return `u-${hex}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

/** "A00101 · name@x.com" / "A00101" / the contact email: how one's own account is named on its pages. */
export function whoLabel(me: { loginId: string | null; email?: string | null }): string {
  return [me.loginId, contactEmail(me.email)].filter(Boolean).join(" · ");
}
