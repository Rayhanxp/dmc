import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "super_admin" | "institution_admin";
export type SessionProfile = {
  id: string;
  email: string | undefined;
  fullName: string;
  role: Role;
  institutionId: string | null;
};

type Session = { kind: "none" } | { kind: "inactive" } | { kind: "ok"; profile: SessionProfile };

/** One auth round-trip per request: layout and page share the result (React cache). */
const loadSession = cache(async (): Promise<Session> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { kind: "none" };
  const { data: profile } = await supabase
    .from("profiles").select("full_name, role, is_active").eq("id", user.id).single();
  if (!profile || !profile.is_active) return { kind: "inactive" };
  let institutionId: string | null = null;
  if (profile.role === "institution_admin") {
    // my_institution_id() is null when the admin's institution is inactive.
    const { data } = await supabase.rpc("my_institution_id");
    institutionId = (data as string | null) ?? null;
  }
  return { kind: "ok", profile: { id: user.id, email: user.email, fullName: profile.full_name, role: profile.role as Role, institutionId } };
});

export async function getSessionProfile(): Promise<SessionProfile | null> {
  const s = await loadSession();
  return s.kind === "ok" ? s.profile : null;
}

export function homeFor(role: Role) {
  return role === "super_admin" ? "/overview" : "/dashboard";
}

/** Server-side role guard. Layouts call this; RLS is still the real wall. */
export async function requireRole(role: Role): Promise<SessionProfile> {
  const s = await loadSession();
  if (s.kind === "none") redirect("/login");
  // Signed in but deactivated, or institution switched off: end the session instead of leaving it half-open.
  if (s.kind === "inactive") redirect("/auth/signout?reason=inactive");
  const p = s.profile;
  if (p.role !== role) redirect(homeFor(p.role));
  if (role === "institution_admin" && !p.institutionId) redirect("/auth/signout?reason=no_institution");
  return p;
}
