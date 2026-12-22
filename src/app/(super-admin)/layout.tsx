import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { shellMedia } from "@/lib/media/shell";
import { whoLabel } from "@/lib/login-id";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("super_admin");
  const supabase = await createClient();
  const [{ count: pending }, { count: institutions }, tNav, t, urls] = await Promise.all([
    supabase.from("remittance_submissions").select("*", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("institutions").select("*", { count: "exact", head: true }),
    getTranslations("nav"),
    getTranslations("shell"),
    shellMedia(null, me.avatarThumbPath), // own avatar; no call when there is none (React-cached for Settings)
  ]);
  return (
    <SuperAdminShell {...superAdminNav(tNav, pending ?? 0)} institutionCount={institutions ?? 0}
      user={{ name: me.fullName, role: t("roleSuperAdmin"), email: whoLabel(me), avatar: urls.avatar }} cmsLogo={urls.platform}>
      {children}
    </SuperAdminShell>
  );
}
