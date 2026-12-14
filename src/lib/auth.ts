import "server-only";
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

export async function getSessionProfile(): Promise<SessionProfile | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from("profiles").select("full_name, role, is_active").eq("id", user.id).single();
  if (!profile || !profile.is_active) return null;
  let institutionId: string | null = null;
  if (profile.role === "institution_admin") {
    const { data } = await supabase.rpc("my_institution_id");
    institutionId = (data as string | null) ?? null;
  }
  return { id: user.id, email: user.email, fullName: profile.full_name, role: profile.role as Role, institutionId };
}

export function homeFor(role: Role) {
  return role === "super_admin" ? "/overview" : "/dashboard";
}

/** Server-side role guard. Layouts call this; RLS is still the real wall. */
export async function requireRole(role: Role): Promise<SessionProfile> {
  const p = await getSessionProfile();
  if (!p) redirect("/login");
  if (p.role !== role) redirect(homeFor(p.role));
  if (role === "institution_admin" && !p.institutionId) redirect("/login?error=no_institution");
  return p;
}
