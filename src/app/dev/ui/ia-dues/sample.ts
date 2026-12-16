import type { DuesList } from "@/lib/dues-data";
import type { DuesOptions } from "@/components/dues/dues-view";
import type { WaiverSample } from "@/components/dues/class-waiver-dialog";
import type { OpeningSample } from "@/components/dues/opening-bulk";

// Invented sample for the dev previews of /dues and /dues/opening (PR 5.3b). Never written to any database.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const CLASSES = [
  { id: "c6", name: "Class 6", name_bn: "ষষ্ঠ শ্রেণি" }, { id: "c8", name: "Class 8", name_bn: "অষ্টম শ্রেণি" },
  { id: "c9", name: "Class 9", name_bn: "নবম শ্রেণি" }, { id: "c10", name: "Class 10", name_bn: "দশম শ্রেণি" },
];
export const OPTS: DuesOptions = {
  classes: CLASSES, sections: ["A", "B"],
  feeTypes: [{ id: "f1", name: "Monthly tuition", nameBn: "মাসিক বেতন", frequency: "monthly" }, { id: "f2", name: "Exam fee", nameBn: "পরীক্ষার ফি", frequency: "one_time" }],
  months: ["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07", "2026-06", "2026-05", "2026-04", "2026-03", "2026-02", "2026-01"], thisMonth: "2026-12",
};
export const LIST: DuesList = {
  total: 214, totalDue: "1184500.00", oldest: "2025-11-01",
  rows: [
    { id: id(1), code: "DMC-0098", name: "Arif Rahman", classId: "c10", section: "A", roll: 12, guardianName: "Abdur Rahman", guardianPhone: "01711 222 333", status: "graduated", outstanding: "14500.00", dueItems: 11, oldestDue: "2025-11-01", lastPaidAt: "2025-12-04T05:00:00Z" },
    { id: id(2), code: "DMC-0142", name: "নুসরাত জাহান", classId: "c8", section: "A", roll: 7, guardianName: "মোঃ জাহাঙ্গীর", guardianPhone: "01812 444 555", status: "active", outstanding: "9000.00", dueItems: 6, oldestDue: "2026-07-01", lastPaidAt: "2026-06-12T05:00:00Z" },
    { id: id(3), code: "DMC-0201", name: "সাদিয়া ইসলাম", classId: "c6", section: "B", roll: 3, guardianName: null, guardianPhone: "01913 666 777", status: "inactive", outstanding: "6000.00", dueItems: 4, oldestDue: "2026-03-01", lastPaidAt: null },
    { id: id(4), code: "DMC-0177", name: "Tanvir Hasan", classId: "c9", section: "A", roll: 21, guardianName: "Habibur Hasan", guardianPhone: "01611 888 999", status: "active", outstanding: "4500.00", dueItems: 3, oldestDue: "2026-10-01", lastPaidAt: "2026-09-30T05:00:00Z" },
    { id: id(5), code: "DMC-0233", name: "মাহিন আহমেদ", classId: "c8", section: "B", roll: 15, guardianName: "রফিক আহমেদ", guardianPhone: null, status: "active", outstanding: "1500.00", dueItems: 1, oldestDue: "2026-12-01", lastPaidAt: "2026-11-05T05:00:00Z" },
  ],
};
export const WAIVER: WaiverSample = {
  form: { classId: "c8", section: "", feeTypeId: "f1", from: "2026-10", to: "2026-11" },
  reason: "বন্যার কারণে অক্টোবর-নভেম্বর বেতন মওকুফ (flood relief)",
  preview: {
    className: "Class 8", fee: "Monthly tuition", from: "2026-10-01", to: "2026-11-01", section: null,
    students: 38, months: 2, items: 71, total: "70500.00", partPaid: 3, skippedPaid: 5, rowsMore: false,
    rows: [
      { id: id(2), code: "DMC-0142", name: "নুসরাত জাহান", roll: 7, section: "A", status: "active", months: 2, amount: "2000.00" },
      { id: id(6), code: "DMC-0150", name: "Rakib Hossain", roll: 9, section: "A", status: "active", months: 2, amount: "1500.00" },
      { id: id(7), code: "DMC-0161", name: "ফারহানা আক্তার", roll: 11, section: "A", status: "inactive", months: 1, amount: "1000.00" },
      { id: id(5), code: "DMC-0233", name: "মাহিন আহমেদ", roll: 15, section: "B", status: "active", months: 2, amount: "2000.00" },
    ],
  },
};
const STUDENTS = [
  { id: id(2), code: "DMC-0142", name: "নুসরাত জাহান", section: "A", roll: 7, status: "active" as const, hasOpening: false },
  { id: id(6), code: "DMC-0150", name: "Rakib Hossain", section: "A", roll: 9, status: "active" as const, hasOpening: true },
  { id: id(7), code: "DMC-0161", name: "ফারহানা আক্তার", section: "A", roll: 11, status: "inactive" as const, hasOpening: false },
  { id: id(5), code: "DMC-0233", name: "মাহিন আহমেদ", section: "B", roll: 15, status: "active" as const, hasOpening: false },
];
export const OPENING_CLASS: OpeningSample = { mode: "class", students: STUDENTS, amounts: { [id(2)]: "2400", [id(7)]: "1800.50" } };
export const OPENING_CSV: OpeningSample = {
  mode: "csv", note: "2025 paper register",
  csv: "Student ID,Amount,Note\nDMC-0142,2400\nDMC-0161,1800.50,পুরনো খাতা থেকে\nDMC-9999,500\nDMC-0150,700\nDMC-0233,1.234",
  preview: { count: 5, ok: 2, errors: 3, total: "4200.50", rows: [
    { line: 1, code: "DMC-0142", studentId: id(2), name: "নুসরাত জাহান", status: "active", amount: "2400.00", note: null, error: null },
    { line: 2, code: "DMC-0161", studentId: id(7), name: "ফারহানা আক্তার", status: "inactive", amount: "1800.50", note: "পুরনো খাতা থেকে", error: null },
    { line: 3, code: "DMC-9999", studentId: null, name: null, status: null, amount: "500.00", note: null, error: "unknown_student" },
    { line: 4, code: "DMC-0150", studentId: id(6), name: "Rakib Hossain", status: "active", amount: "700.00", note: null, error: "opening_exists" },
    { line: 5, code: "DMC-0233", studentId: id(5), name: "মাহিন আহমেদ", status: "active", amount: null, note: null, error: "invalid_amount" },
  ] },
};
export const OPENING_OK: OpeningSample = { ...OPENING_CSV, csv: "DMC-0142,2400\nDMC-0161,1800.50,পুরনো খাতা থেকে",
  preview: { ...OPENING_CSV.preview!, count: 2, errors: 0, rows: OPENING_CSV.preview!.rows.slice(0, 2) } };
