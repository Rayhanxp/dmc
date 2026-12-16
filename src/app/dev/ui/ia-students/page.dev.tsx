import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { StudentsView } from "@/components/students/students-view";
import type { Locale } from "@/i18n/config";
import type { ListParams } from "@/lib/students-data";
import { CHARGE, LIST, MONTHS } from "./sample";

export const metadata = { title: "Kosh · Students preview (dev)" };

// Dev-only preview of /students (PR 5.2). Invented sample; never written to any database.
// ?v=dues: "With dues only". ?v=none: a new institution (no students). ?v=nomatch: a search with no result. ?v=charge: "Charge a class" opens with a sample preview.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const v = (await searchParams).v;
  const p: ListParams = { q: v === "nomatch" ? "zzz" : null, classId: null, section: null, status: "active", duesOnly: v === "dues", page: 1 };
  const data = v === "none" ? { ...LIST, rows: [], total: 0, counts: { active: 0, inactive: 0, graduated: 0 }, sections: [] }
    : v === "nomatch" ? { ...LIST, rows: [], total: 0 }
    : v === "dues" ? { ...LIST, rows: LIST.rows.filter((r) => r.outstanding !== "0.00"), total: 41 } : LIST;
  return (
    <NavPathOverride path="/students"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <StudentsView data={data} p={p} months={MONTHS} locale={(await getLocale()) as Locale} basePath="/dev/ui/ia-students"
        chargeSample={v === "charge" ? CHARGE : undefined} />
    </InstitutionShell></NavPathOverride>
  );
}
