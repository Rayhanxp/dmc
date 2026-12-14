import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const { data: inst } = await supabase.from("institutions").select("name, code").eq("id", me.institutionId!).single();
  return (
    <InstitutionShell {...institutionNav()}
      institution={{ name: inst?.name ?? "Institution", code: inst?.code ?? "" }}
      user={{ name: me.fullName, role: "Institution Admin", email: me.email }}>
      {children}
    </InstitutionShell>
  );
}
