import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { StudentProfileView } from "@/components/students/student-profile-view";
import type { Locale } from "@/i18n/config";
import { BackfillDialog } from "@/components/students/dues-dialogs";
import { BACKFILL, FEES, MONTHS, PROFILE, PROFILE_INACTIVE } from "../ia-students/sample";

export const metadata = { title: "Kosh · Student profile preview (dev)" };

// Dev-only preview of /students/[id] (PR 5.2). Invented sample; never written to any database.
// ?v=inactive: the same student after deactivation. ?v=backfill: "Add past months" open with a sample preview. ?year=2025: grid year. Dialogs open; saving needs a signed-in admin and fails here.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { v, year } = await searchParams;
  return (
    <NavPathOverride path="/students"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <StudentProfileView data={v === "inactive" ? PROFILE_INACTIVE : PROFILE} months={MONTHS} locale={(await getLocale()) as Locale} page={1} year={year ? Number(year) : undefined} />
      {v === "backfill" && <BackfillDialog student={{ ...PROFILE.student, className: null, admittedOn: "2026-08-12", admissionMonth: "2026-08-01" }} feeTypes={FEES}
        months={MONTHS} fee="f1" sample={BACKFILL} />}
    </InstitutionShell></NavPathOverride>
  );
}
