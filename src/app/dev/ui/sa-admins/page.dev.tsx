import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { AdminsView } from "@/components/super-admin/admins-view";
import { readAdminParams } from "@/lib/sa-params";
import type { Locale } from "@/i18n/config";
import { ME, sampleAdmins } from "../sa6b-sample";

export const metadata = { title: "CMS · SA admin management preview (dev)" };

// Dev-only preview with invented people (never in any database). The buttons call the real actions, which refuse
// without a signed-in Super Admin.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <NavPathOverride path="/admins"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <AdminsView d={sampleAdmins()} p={readAdminParams(sp)} meId={ME} today="2026-12-17" locale={(await getLocale()) as Locale}
        emailMode={sp.mode === "smtp" ? "smtp" : "link"} />
    </SuperAdminShell></NavPathOverride>
  );
}
