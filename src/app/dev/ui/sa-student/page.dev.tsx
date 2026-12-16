import { getLocale, getTranslations } from "next-intl/server";
import { SuperAdminShell } from "@/components/shell/app-shell";
import { superAdminNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { StudentProfileView } from "@/components/students/student-profile-view";
import type { Locale } from "@/i18n/config";
import { MONTHS, PROFILE } from "../ia-students/sample";
import { realProfile } from "../sa-sample";

export const metadata = { title: "Kosh · SA read-only student profile preview (dev)" };

// Dev-only preview of /institutions/[id]/students/[sid] (PR 5.3c): the Institution Admin's profile, read only.
// Invented sample; never written to any database.
export default async function Page() {
  const inst = realProfile(0);
  return (
    <NavPathOverride path="/institutions"><SuperAdminShell {...superAdminNav(await getTranslations("nav"), 0, "/dev/ui/sa-institutions")} institutionCount={5}
      user={{ name: "Super Admin", role: "Platform owner", email: "owner@example.com" }}>
      <StudentProfileView data={{ ...PROFILE, classes: [], feeTypes: [] }} months={MONTHS} locale={(await getLocale()) as Locale} page={1}
        ro={{ base: `/institutions/${inst.id}`, instName: inst.name }} />
    </SuperAdminShell></NavPathOverride>
  );
}
