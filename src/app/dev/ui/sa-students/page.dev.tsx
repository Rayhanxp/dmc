import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SaStudentsView } from "@/components/super-admin/sa-students-view";
import { readSaStudentParams } from "@/lib/sa-params";
import type { Locale } from "@/i18n/config";
import { sampleStudents } from "../sa6b-sample";

export const metadata = { title: "CMS · SA students preview (dev)" };

// Dev-only preview with invented figures (never in any database). ?v=none shows the empty state.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <NavPathOverride path="/students-all"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 4)} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <SaStudentsView data={sampleStudents(sp.v === "none")} p={readSaStudentParams(sp)} locale={(await getLocale()) as Locale} />
    </SuperAdminShell></NavPathOverride>
  );
}
