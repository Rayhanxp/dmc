import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("super_admin");
  const supabase = await createClient();
  const [{ count: pending }, { count: institutions }] = await Promise.all([
    supabase.from("remittance_submissions").select("*", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("institutions").select("*", { count: "exact", head: true }),
  ]);
  return (
    <SuperAdminShell {...superAdminNav(pending ?? 0)} institutionCount={institutions ?? 0}
      user={{ name: me.fullName, role: "Super Admin", email: me.email }}>
      {children}
    </SuperAdminShell>
  );
}
