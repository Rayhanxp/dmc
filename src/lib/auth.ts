import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "super_admin" | "institution_admin";
export type SessionProfile = {
  id: string;
  /** The Auth email: a real one, or the hidden synthetic one (6g). Never show it directly: use contactEmail(). */
  email: string | undefined;
  /** Sign-in ID (037): A00101 / S01. */
  loginId: string | null;
  fullName: string;
  role: Role;
  institutionId: string | null;
  /** 'bn' | 'en', or null when the user has not chosen yet (then the cookie decides). */
  preferredLanguage: string | null;
  /** null = never chose a password (invited, or seeded with a temporary one): must set one before anything else. */
  passwordSetAt: string | null;
  /** Own profile picture (migration 030): Storage paths, signed by the layout; only the user can read them. */
  avatarPath: string | null;
  avatarThumbPath: string | null;
};

type Session = { kind: "none" } | { kind: "inactive" } | { kind: "ok"; profile: SessionProfile };

/** One auth round-trip per request: layout and page share the result (React cache). */
const loadSession = cache(async (): Promise<Session> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { kind: "none" };
  const { data: profile, error } = await supabase
    .from("profiles").select("full_name, login_id, role, is_active, preferred_language, password_set_at, avatar_path, avatar_thumb_path").eq("id", user.id).maybeSingle();
  // A failed query (e.g. migration 012 not applied yet) must surface, not quietly sign the user out as "inactive".
  if (error) throw new Error(`profile lookup failed: ${error.message}`);
  if (!profile || !profile.is_active) return { kind: "inactive" };
  let institutionId: string | null = null;
  if (profile.role === "institution_admin") {
    // my_institution_id() is null when the admin's institution is inactive.
    const { data } = await supabase.rpc("my_institution_id");
    institutionId = (data as string | null) ?? null;
  }
  return { kind: "ok", profile: { id: user.id, email: user.email, loginId: profile.login_id ?? null, fullName: profile.full_name, role: profile.role as Role, institutionId, preferredLanguage: profile.preferred_language ?? null, passwordSetAt: profile.password_set_at ?? null,
    avatarPath: profile.avatar_path ?? null, avatarThumbPath: profile.avatar_thumb_path ?? null } };
});

export async function getSessionProfile(): Promise<SessionProfile | null> {
  const s = await loadSession();
  return s.kind === "ok" ? s.profile : null;
}

/** The signed-in user's saved language, or null (signed out, inactive, or not chosen yet). Cached per request. */
export async function getSessionLanguage(): Promise<string | null> {
  // Supabase not configured (fresh checkout, dev gallery): there is no session to read; the cookie decides.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  const s = await loadSession();
  return s.kind === "ok" ? s.profile.preferredLanguage : null;
}

export function homeFor(role: Role) {
  return role === "super_admin" ? "/overview" : "/dashboard";
}

/**
 * Any signed-in, active user (the set/reset password pages). Deactivated users and admins of an inactive
 * institution are signed out, exactly as in requireRole. No password-set check here — these pages ARE that step.
 */
export async function requireSession(): Promise<SessionProfile> {
  const s = await loadSession();
  if (s.kind === "none") redirect("/login");
  // Signed in but deactivated, or institution switched off: end the session instead of leaving it half-open.
  if (s.kind === "inactive") redirect("/auth/signout?reason=inactive");
  const p = s.profile;
  if (p.role === "institution_admin" && !p.institutionId) redirect("/auth/signout?reason=no_institution");
  return p;
}

/** Server-side role guard. Layouts call this; RLS is still the real wall. */
export async function requireRole(role: Role): Promise<SessionProfile> {
  const p = await requireSession();
  // Nothing else opens until the user has chosen their own password (invited admins, seeded Super Admin).
  if (!p.passwordSetAt) redirect("/set-password");
  if (p.role !== role) redirect(homeFor(p.role));
  return p;
}
