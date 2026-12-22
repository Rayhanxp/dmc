import { getLocale, getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { SchoolSettingsView } from "@/components/school/school-settings-view";
import type { FeeTemplateRow, SchoolSettings, TemplateRow } from "@/lib/school-data";
import { samplePic } from "../media/sample-pic";
import type { Locale } from "@/i18n/config";

export const metadata = { title: "CMS · Institution settings preview (dev)" };

// Dev-only preview of Settings → Fee categories / Classes (PR 5.1). Invented names and amounts; never written to any database.
// ?v=none shows the empty states (a new institution). ?pic=1 adds the logo, picture and CMS logo (6d) drawn in code;
// ?info=empty shows an institution whose optional info is not filled in. The dialogs open, but saving needs a signed-in admin and fails here.
const TEMPLATES: TemplateRow[] = [
  { key: "ssc_voc_9", level: "ssc_voc", name: "Class 9 (SSC Voc)", name_bn: "নবম শ্রেণি (এসএসসি ভোকেশনাল)", board: "Bangladesh Technical Education Board" },
  { key: "ssc_voc_10", level: "ssc_voc", name: "Class 10 (SSC Voc)", name_bn: "দশম শ্রেণি (এসএসসি ভোকেশনাল)", board: "Bangladesh Technical Education Board" },
  { key: "hsc_bmt_11", level: "hsc_bmt", name: "Class 11 (HSC BMT)", name_bn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", board: "Bangladesh Technical Education Board" },
  { key: "hsc_bmt_12", level: "hsc_bmt", name: "Class 12 (HSC BMT)", name_bn: "দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)", board: "Bangladesh Technical Education Board" },
  { key: "degree_ba", level: "degree", name: "BA", name_bn: "বিএ (পাস)", board: "National University" },
  { key: "degree_bss", level: "degree", name: "BSS", name_bn: "বিএসএস (পাস)", board: "National University" },
  { key: "masters_ma", level: "masters", name: "MA", name_bn: "এমএ", board: "National University" },
];

// Same 4 rows as migration 021's fee_type_templates.
const FEE_TEMPLATES: FeeTemplateRow[] = [
  { key: "admission_registration", name: "Admission & Registration Fee", name_bn: "ভর্তি ও রেজিস্ট্রেশন ফি", frequency: "one_time", admission_only: true },
  { key: "form_fillup", name: "Form Fill-up Fee", name_bn: "ফরম ফিলআপ ফি", frequency: "one_time", admission_only: false },
  { key: "monthly_tuition", name: "Monthly Tuition Fee", name_bn: "মাসিক বেতন", frequency: "monthly", admission_only: false },
  { key: "exam", name: "Exam Fee", name_bn: "পরীক্ষা ফি", frequency: "one_time", admission_only: false },
];

const DATA: SchoolSettings = {
  feeTypes: [
    { id: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", amount: "1200.00", active: true, admissionOnly: false, templateKey: "monthly_tuition" },
    { id: "f2", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", frequency: "one_time", amount: "5000.00", active: true, admissionOnly: true, templateKey: "admission_registration" },
    { id: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", frequency: "one_time", amount: "1500.00", active: true, admissionOnly: false, templateKey: "exam" },
    { id: "f4", name: "Computer lab", nameBn: null, frequency: "monthly", amount: "300.00", active: true, admissionOnly: false, templateKey: null },
    { id: "f5", name: "Session charge 2025", nameBn: null, frequency: "one_time", amount: "2000.00", active: false, admissionOnly: false, templateKey: null },
  ],
  feeTemplates: FEE_TEMPLATES,
  templates: TEMPLATES,
  classes: [
    { id: "c1", name: "Class 11 (HSC BMT)", name_bn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", level: "hsc_bmt", sortOrder: 30, archived: false,
      fees: [{ feeTypeId: "f1", amount: "1200.00" }, { feeTypeId: "f4", amount: "300.00" }, { feeTypeId: "f2", amount: "5000.00" }],
      activeStudents: 86, totalStudents: 91, outstanding: "148350.00" },
    { id: "c2", name: "Class 12 (HSC BMT)", name_bn: "দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)", level: "hsc_bmt", sortOrder: 40, archived: false,
      fees: [{ feeTypeId: "f1", amount: "1300.00" }, { feeTypeId: "f3", amount: "1500.00" }], activeStudents: 74, totalStudents: 78, outstanding: "96200.50" },
    { id: "c3", name: "BA", name_bn: "বিএ (পাস)", level: "degree", sortOrder: 50, archived: false, fees: [], activeStudents: 0, totalStudents: 0, outstanding: "0.00" },
    { id: "c4", name: "Computer Office Application", name_bn: null, level: null, sortOrder: 90, archived: true,
      fees: [{ feeTypeId: "f5", amount: "2000.00" }], activeStudents: 0, totalStudents: 12, outstanding: "4000.00" },
  ],
};

// 6d: the read-only institution info card (invented values; the real page reads the layout's cached row).
const INFO = { name: "Dhaka Management College", name_bn: "ঢাকা ম্যানেজমেন্ট কলেজ", code: "DMC-001", logo_path: null,
  address: "House 12, Road 5, Dhanmondi, Dhaka 1205", phone: "+880 1700-000000", eiin: "100000", board_college_code: "1000", established_year: 1998 };
const INFO_EMPTY = { ...INFO, name_bn: null, phone: null, eiin: null, board_college_code: null, established_year: null };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const none = sp.v === "none";
  const on = sp.pic === "1"; // media PR: logo + profile picture (drawn in code); without it the "No picture yet" state
  const data = none ? { ...DATA, feeTypes: [], classes: [] } : DATA;
  return (
    <NavPathOverride path="/account/settings"><InstitutionShell {...institutionNav(await getTranslations("nav"))} cmsLogo={on ? samplePic(205, "logo") : null} institution={{ name: "Dhaka Management College", code: "DMC-001", logo: on ? samplePic(245, "logo") : null }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com", avatar: on ? samplePic(150) : null }}>
      <SchoolSettingsView data={data} locale={(await getLocale()) as Locale}
        media={{ instName: "Dhaka Management College", logo: on ? samplePic(245, "logo") : null, userName: "Kamal Hossain", avatar: on ? samplePic(150) : null }}
        me={{ name: "Kamal Hossain", email: null, loginId: "A00101" }} info={sp.info === "empty" ? INFO_EMPTY : INFO} />
    </InstitutionShell></NavPathOverride>
  );
}
