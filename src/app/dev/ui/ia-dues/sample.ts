import type { DuesList } from "@/lib/dues-data";
import type { DuesOptions } from "@/components/dues/dues-view";
import type { OpeningSample } from "@/components/dues/opening-bulk";

// Invented sample for the dev previews of /dues and /dues/opening (PR 5.3b). Never written to any database.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const CLASSES = [
  { id: "c6", name: "Class 6", name_bn: "ষষ্ঠ শ্রেণি" }, { id: "c8", name: "Class 8", name_bn: "অষ্টম শ্রেণি" },
  { id: "c9", name: "Class 9", name_bn: "নবম শ্রেণি" }, { id: "c10", name: "Class 10", name_bn: "দশম শ্রেণি" },
];
export const OPTS: DuesOptions = {
  classes: CLASSES,
  months: ["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07", "2026-06", "2026-05", "2026-04", "2026-03", "2026-02", "2026-01"],
};
export const LIST: DuesList = {
  total: 214, totalDue: "1184500.00", oldest: "2025-11-01",
  rows: [
    { id: id(1), code: "01-26-0098", name: "Arif Rahman", classId: "c10", fatherName: "Abdur Rahman", studentPhone: null, guardianPhone: "01711 222 333", status: "graduated", outstanding: "14500.00", dueItems: 11, oldestDue: "2025-11-01", lastPaidAt: "2025-12-04T05:00:00Z" },
    { id: id(2), code: "01-26-0142", name: "নুসরাত জাহান", classId: "c8", fatherName: "মোঃ জাহাঙ্গীর", studentPhone: null, guardianPhone: "01812 444 555", status: "active", outstanding: "9000.00", dueItems: 6, oldestDue: "2026-07-01", lastPaidAt: "2026-06-12T05:00:00Z" },
    { id: id(3), code: "01-26-0201", name: "সাদিয়া ইসলাম", classId: "c6", fatherName: null, studentPhone: null, guardianPhone: "01913 666 777", status: "inactive", outstanding: "6000.00", dueItems: 4, oldestDue: "2026-03-01", lastPaidAt: null },
    { id: id(4), code: "01-26-0177", name: "Tanvir Hasan", classId: "c9", fatherName: "Habibur Hasan", studentPhone: null, guardianPhone: "01611 888 999", status: "active", outstanding: "4500.00", dueItems: 3, oldestDue: "2026-10-01", lastPaidAt: "2026-09-30T05:00:00Z" },
    { id: id(5), code: "01-26-0233", name: "মাহিন আহমেদ", classId: "c8", fatherName: "রফিক আহমেদ", studentPhone: null, guardianPhone: null, status: "active", outstanding: "1500.00", dueItems: 1, oldestDue: "2026-12-01", lastPaidAt: "2026-11-05T05:00:00Z" },
  ],
};
const STUDENTS = [
  { id: id(2), code: "01260142", name: "নুসরাত জাহান", status: "active" as const, hasOpening: false },
  { id: id(6), code: "01260150", name: "Rakib Hossain", status: "active" as const, hasOpening: true },
  { id: id(7), code: "01260161", name: "ফারহানা আক্তার", status: "inactive" as const, hasOpening: false },
  { id: id(5), code: "01260233", name: "মাহিন আহমেদ", status: "active" as const, hasOpening: false },
];
export const OPENING_CLASS: OpeningSample = { mode: "class", students: STUDENTS, amounts: { [id(2)]: "2400", [id(7)]: "1800.50" } };
export const OPENING_CSV: OpeningSample = {
  mode: "csv", note: "2025 paper register",
  csv: "Student ID,Amount,Note\n01-26-0142,2400\n01-26-0161,1800.50,পুরনো খাতা থেকে\n01-26-9999,500\n01-26-0150,700\n01-26-0233,1.234",
  preview: { count: 5, ok: 2, errors: 3, total: "4200.50", rows: [
    { line: 1, code: "01-26-0142", studentId: id(2), name: "নুসরাত জাহান", status: "active", amount: "2400.00", note: null, error: null },
    { line: 2, code: "01-26-0161", studentId: id(7), name: "ফারহানা আক্তার", status: "inactive", amount: "1800.50", note: "পুরনো খাতা থেকে", error: null },
    { line: 3, code: "01-26-9999", studentId: null, name: null, status: null, amount: "500.00", note: null, error: "unknown_student" },
    { line: 4, code: "01-26-0150", studentId: id(6), name: "Rakib Hossain", status: "active", amount: "700.00", note: null, error: "opening_exists" },
    { line: 5, code: "01-26-0233", studentId: id(5), name: "মাহিন আহমেদ", status: "active", amount: null, note: null, error: "invalid_amount" },
  ] },
};
export const OPENING_OK: OpeningSample = { ...OPENING_CSV, csv: "01-26-0142,2400\n01-26-0161,1800.50,পুরনো খাতা থেকে",
  preview: { ...OPENING_CSV.preview!, count: 2, errors: 0, rows: OPENING_CSV.preview!.rows.slice(0, 2) } };
