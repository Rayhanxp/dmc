import { getTranslations } from "next-intl/server";
import { InstitutionShell } from "@/components/shell/app-shell";
import { institutionNav } from "@/components/shell/nav-config";
import { NavPathOverride } from "@/components/shell/nav";
import { StudentImport } from "@/components/students/student-import";
import type { ImportPreview, ImportPreviewRow } from "@/actions/student-import";

export const metadata = { title: "CMS · Import students preview (dev)" };

// Dev-only preview of /students/import (PR 5.3d). Invented sample; never written to any database.
// ?v=empty (default) | errors (a check with row problems) | ok (no problems, fees from past months: the tick).
const CLASSES = [
  { id: "c9", name: "Class 9 (SSC Voc)", name_bn: "নবম শ্রেণি (এসএসসি ভোক)" },
  { id: "c10", name: "Class 10 (SSC Voc)", name_bn: "দশম শ্রেণি (এসএসসি ভোক)" },
  { id: "c11", name: "Class 11 (HSC BMT)", name_bn: null },
];
const CSV = `name,class,father_name,mother_name,student_phone,guardian_phone,admission_date,fee_start_month,monthly_fee,previous_balance,old_number
Rahim Uddin,Class 10 (SSC Voc),Abdul Karim,,,01712345678,10/01/2025,2026-12,,,
নুসরাত জাহান,দশম শ্রেণি (এসএসসি ভোক),মোঃ জাহাঙ্গীর,রোকেয়া বেগম,,,,2026-10,,2500,
Sabbir Hossain,Class 10 (SSC Voc),,,01812345678,,,2026-12,1200,,2024-0031
Mitu Akter,Class 9 (SSC Voc),Harun Akter,,,,,2026-11,,,
Tania Sultana,Class 10 (SSC Voc),,,,,,2026-12,,,
`;
const row = (x: Partial<ImportPreviewRow> & { line: number; name: string }): ImportPreviewRow => ({
  code: null, classId: "c10", className: "Class 10 (SSC Voc)", classNameBn: "দশম শ্রেণি (এসএসসি ভোক)", fatherName: null, motherName: null,
  studentPhone: null, phone: null, unkeyed: false, admittedOn: "2026-12-01", feeStart: "2026-12-01", monthlyFee: null, perMonth: "1500.00",
  previousBalance: null, existing: false, monthsNow: 1, charges: "1500.00", pastMonths: 0, pastTotal: "0.00", error: null, ...x,
});
const OK: ImportPreview = {
  rows: [
    row({ line: 1, name: "Rahim Uddin", fatherName: "Abdul Karim", phone: "01712345678", admittedOn: "2025-01-10" }),
    row({ line: 2, name: "নুসরাত জাহান", fatherName: "মোঃ জাহাঙ্গীর", motherName: "রোকেয়া বেগম", feeStart: "2026-10-01", admittedOn: "2026-10-01",
      previousBalance: "2500.00", monthsNow: 3, charges: "4500.00", pastMonths: 2, pastTotal: "3000.00" }),
    row({ line: 3, name: "Sabbir Hossain", code: "2024-0031", studentPhone: "01812345678", monthlyFee: "1200.00", perMonth: "1200.00", charges: "1200.00" }),
    row({ line: 4, name: "Mitu Akter", fatherName: "Harun Akter", classId: "c9", className: "Class 9 (SSC Voc)", classNameBn: "নবম শ্রেণি (এসএসসি ভোক)", existing: true }),
    row({ line: 5, name: "Tania Sultana", unkeyed: true }),
  ],
  count: 5, new: 4, existing: 1, errors: 0, unkeyed: 1, charges: "8700.00", opening: "2500.00", total: "11200.00",
  pastRows: 1, pastTotal: "3000.00", pastFrom: "2026-10-01", pastTo: "2026-11-01", thisMonth: "2026-12-01",
};
const ERR: ImportPreview = {
  ...OK, new: 2, existing: 1, errors: 2,
  rows: [OK.rows[0], { ...OK.rows[1], error: "invalid_month", feeStart: null }, { ...OK.rows[2], classId: null, className: null, error: "unknown_class" }, OK.rows[3], OK.rows[4]],
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const v = (await searchParams).v ?? "empty";
  const sample = v === "ok" ? { csv: CSV, preview: OK } : v === "errors" ? { csv: CSV, preview: ERR } : undefined;
  return (
    <NavPathOverride path="/students"><InstitutionShell {...institutionNav(await getTranslations("nav"))} institution={{ name: "Dhaka Management College", code: "DMC-001" }}
      user={{ name: "Kamal Hossain", role: "Institution Admin", email: "admin@example.com" }}>
      <StudentImport classes={CLASSES} sample={sample} />
    </InstitutionShell></NavPathOverride>
  );
}
