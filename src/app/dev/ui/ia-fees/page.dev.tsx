import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { FeesView } from "@/components/fees/fees-view";
import { readFeesParams, type ChargeRow, type FeesData } from "@/lib/fees-data";
import type { FeeTemplateRow } from "@/lib/school-data";
import type { Locale } from "@/i18n/config";

export const metadata = { title: "CMS · Fee management preview (dev)" };

// Dev-only preview of /fees (6c). Invented names and amounts; never written to any database. ?tab=classes|categories|charges,
// ?v=none shows the empty states (a new institution). Dialogs open, but saving needs a signed-in admin and fails here.
const FEE_TEMPLATES: FeeTemplateRow[] = [
  { key: "admission_registration", name: "Admission & Registration Fee", name_bn: "ভর্তি ও রেজিস্ট্রেশন ফি", frequency: "one_time", admission_only: true },
  { key: "form_fillup", name: "Form Fill-up Fee", name_bn: "ফরম ফিলআপ ফি", frequency: "one_time", admission_only: false },
  { key: "monthly_tuition", name: "Monthly Tuition Fee", name_bn: "মাসিক বেতন", frequency: "monthly", admission_only: false },
  { key: "exam", name: "Exam Fee", name_bn: "পরীক্ষা ফি", frequency: "one_time", admission_only: false },
];

const CHARGES: ChargeRow[] = [
  { id: "9", at: "2026-12-14T05:12:00Z", classId: "c2", className: "Class 12 (HSC BMT)", classNameBn: "দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)", section: null,
    fee: "Form Fill-up Fee", month: "2027-01", amount: "2500.00", students: 74, total: "185000.00", by: "Kamal Hossain" },
  { id: "8", at: "2026-11-20T08:40:00Z", classId: "c1", className: "Class 11 (HSC BMT)", classNameBn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", section: "A",
    fee: "Exam Fee", month: "2026-12", amount: "1500.00", students: 44, total: "66000.00", by: "Kamal Hossain" },
  { id: "7", at: "2026-11-20T08:38:00Z", classId: "c1", className: "Class 11 (HSC BMT)", classNameBn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", section: "B",
    fee: "Exam Fee", month: "2026-12", amount: "1500.00", students: 42, total: "63000.00", by: "Nasrin Akter" },
  { id: "6", at: "2026-06-02T04:00:00Z", classId: null, className: "Computer Office Application", classNameBn: null, section: null,
    fee: "Session charge 2025", month: "2026-06", amount: "2000.00", students: 12, total: "24000.00", by: null },
];

const DATA: FeesData = {
  month: "2026-12",
  kpi: { monthlyCategories: 2, oneTimeCategories: 3, monthlyTotal: "220700.00", different: 9 },
  feeTypes: [
    { id: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", amount: "1200.00", active: true, admissionOnly: false, templateKey: "monthly_tuition" },
    { id: "f4", name: "Computer lab", nameBn: null, frequency: "monthly", amount: "300.00", active: true, admissionOnly: false, templateKey: null },
    { id: "f2", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", frequency: "one_time", amount: "5000.00", active: true, admissionOnly: true, templateKey: "admission_registration" },
    { id: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", frequency: "one_time", amount: "1500.00", active: true, admissionOnly: false, templateKey: "exam" },
    { id: "f5", name: "Session charge 2025", nameBn: null, frequency: "one_time", amount: "2000.00", active: false, admissionOnly: false, templateKey: null },
  ],
  classes: [
    { id: "c1", name: "Class 11 (HSC BMT)", name_bn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)",
      fees: [{ feeTypeId: "f1", amount: "1200.00" }, { feeTypeId: "f4", amount: "300.00" }, { feeTypeId: "f2", amount: "5000.00" }],
      activeStudents: 86, different: 6, monthlyTotal: "124500.00" },
    { id: "c2", name: "Class 12 (HSC BMT)", name_bn: "দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)",
      fees: [{ feeTypeId: "f1", amount: "1300.00" }, { feeTypeId: "f3", amount: "1500.00" }], activeStudents: 74, different: 3, monthlyTotal: "96200.00" },
    { id: "c3", name: "BA", name_bn: "বিএ (পাস)", fees: [], activeStudents: 0, different: 0, monthlyTotal: "0.00" },
  ],
  stats: { f1: { students: 172, activeStudents: 160 }, f4: { students: 90, activeStudents: 83 }, f2: { students: 165, activeStudents: 160 },
    f3: { students: 116, activeStudents: 116 }, f5: { students: 12, activeStudents: 0 } },
  sections: ["A", "B"],
  feeTemplates: null,
  charges: null,
};
const EMPTY: FeesData = { month: "2026-12", kpi: { monthlyCategories: 0, oneTimeCategories: 0, monthlyTotal: "0.00", different: 0 },
  feeTypes: [], classes: [], stats: {}, sections: [], feeTemplates: null, charges: null };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const p = readFeesParams(sp);
  const base = sp.v === "none" ? EMPTY : DATA;
  const none = base === EMPTY;
  const data: FeesData = { ...base,
    feeTemplates: p.tab === "categories" ? FEE_TEMPLATES : null,
    charges: p.tab === "charges" ? { rows: none ? [] : CHARGES, total: none ? 0 : CHARGES.length } : null };
  return (
    <NavPathOverride path="/fees"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001", logo: null }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com", avatar: null }}>
      <FeesView data={data} p={p} locale={(await getLocale()) as Locale} months={{ this: "2026-12-01", next: "2027-01-01", today: "2026-12-17" }} />
    </InstitutionShell></NavPathOverride>
  );
}
