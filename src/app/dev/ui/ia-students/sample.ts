import type { ClassOption, DueRow, FeeOption, StudentList, StudentProfile, StudentRow } from "@/lib/students-data";
import type { BackfillPreview } from "@/actions/students";
import type { Months } from "@/components/students/student-dialogs";
import type { ChargeSample } from "@/components/students/charge-class-dialog";
import { samplePic } from "../media/sample-pic";

// Dev-only sample for the Students previews (PR 5.2, 5.2c). Invented names, codes, phones and amounts; never written to any database.

export const MONTHS: Months = { this: "2026-12-01", next: "2027-01-01", today: "2026-12-15" };

export const FEES: FeeOption[] = [
  { id: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", amount: "1200.00", admissionOnly: false },
  { id: "f4", name: "Computer lab", nameBn: null, frequency: "monthly", amount: "300.00", admissionOnly: false },
  { id: "f2", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", frequency: "one_time", amount: "5000.00", admissionOnly: true },
  { id: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", frequency: "one_time", amount: "1500.00", admissionOnly: false },
  { id: "f5", name: "Form Fill-up Fee", nameBn: "ফরম ফিলআপ ফি", frequency: "one_time", amount: "2500.00", admissionOnly: false },
];

export const CLASSES: ClassOption[] = [
  { id: "c1", name: "Class 11 (HSC BMT)", name_bn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", fees: [{ feeTypeId: "f1", amount: "1200.00" }, { feeTypeId: "f4", amount: "300.00" }, { feeTypeId: "f2", amount: "5000.00" }] },
  { id: "c2", name: "Class 12 (HSC BMT)", name_bn: "দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)", fees: [{ feeTypeId: "f1", amount: "1300.00" }, { feeTypeId: "f3", amount: "1500.00" }] },
  { id: "c3", name: "BA", name_bn: "বিএ (পাস)", fees: [] },
];

const row = (r: Omit<StudentRow, "dueItems" | "oldestDue" | "lastPaidAt" | "photo" | "thumbPath"> & Partial<StudentRow>): StudentRow =>
  ({ dueItems: 0, oldestDue: null, lastPaidAt: null, photo: null, thumbPath: null, ...r });
const ROWS: StudentRow[] = [
  row({ id: "00000000-0000-4000-8000-000000000001", photo: samplePic(200), studentNo: "01260012", code: "R-012", name: "Nusrat Jahan", classId: "c1", fatherName: "Abdul Karim", studentPhone: "01811000222", guardianPhone: "01712345678", status: "active", outstanding: "7300.00", dueItems: 4, oldestDue: "2026-10-01", lastPaidAt: "2026-11-14T06:10:00Z" }),
  row({ id: "00000000-0000-4000-8000-000000000002", studentNo: "01260013", code: null, name: "মোঃ রাকিবুল হাসান", classId: "c1", fatherName: "মোঃ সেলিম", studentPhone: null, guardianPhone: "01811223344", status: "active", outstanding: "0.00", lastPaidAt: "2026-12-02T05:00:00Z" }),
  row({ id: "00000000-0000-4000-8000-000000000003", photo: samplePic(30), studentNo: "01260021", code: "R-021", name: "Tanvir Ahmed", classId: "c1", fatherName: null, studentPhone: null, guardianPhone: "01999887766", status: "active", outstanding: "1500.00", dueItems: 1, oldestDue: "2026-12-01", lastPaidAt: "2026-11-03T05:00:00Z" }),
  row({ id: "00000000-0000-4000-8000-000000000004", photo: samplePic(320), studentNo: "01250107", code: "R-107", name: "Sadia Islam", classId: "c2", fatherName: "Rafiqul Islam", studentPhone: "01733445566", guardianPhone: null, status: "active", outstanding: "13050.50", dueItems: 9, oldestDue: "2026-04-01", lastPaidAt: "2026-03-10T05:00:00Z" }),
  row({ id: "00000000-0000-4000-8000-000000000005", studentNo: "01250110", code: null, name: "ফারহানা আক্তার", classId: "c2", fatherName: "আব্দুল লতিফ", studentPhone: null, guardianPhone: "01555000111", status: "active", outstanding: "0.00" }),
  row({ id: "00000000-0000-4000-8000-000000000006", studentNo: "01250144", code: "R-144", name: "Imran Hossain", classId: "c2", fatherName: "Jalal Uddin", studentPhone: null, guardianPhone: "01612121212", status: "active", outstanding: "2600.00", dueItems: 2, oldestDue: "2026-11-01", lastPaidAt: "2026-10-28T05:00:00Z" }),
];

export const LIST: StudentList = {
  rows: ROWS, total: 160, counts: { active: 160, inactive: 9, graduated: 74 }, classes: CLASSES, feeTypes: FEES,
  classCards: [
    { id: "c1", name: "Class 11 (HSC BMT)", name_bn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", active: 86, due: "102000.00" },
    { id: "c2", name: "Class 12 (HSC BMT)", name_bn: "দ্বাদশ শ্রেণি (এইচএসসি বিএমটি)", active: 74, due: "48650.50" },
    { id: "c3", name: "BA", name_bn: "বিএ (পাস)", active: 0, due: "3000.00" },
  ],
  totalDue: "153650.50", studentsWithDue: 41,
};

const ID = "00000000-0000-4000-8000-000000000001";
const T = { feeTypeId: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly" as const };
const due = (n: number, period: string, x: Partial<DueRow> = {}): DueRow => ({ id: `o${n}`, period, ...T, due: "1500.00", paid: "1500.00", waived: "0.00", outstanding: "0.00",
  receipt: "DMC-001-2026-000123", receiptId: "p2", paidAt: `${period.slice(0, 8)}05T05:00:00Z`, ...x });
const TUITION: DueRow[] = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map((m, i) => {
  const period = `2026-${m}-01`;
  if (m === "07") return due(i, period, { paid: "0.00", waived: "1500.00", receipt: null, receiptId: null, paidAt: null });
  if (m === "10") return due(i, period, { paid: "700.00", outstanding: "800.00", receipt: "DMC-001-2026-000187", receiptId: "p3", paidAt: "2026-11-14T06:10:00Z" });
  if (m === "11" || m === "12") return due(i, period, { paid: "0.00", outstanding: "1500.00", receipt: null, receiptId: null, paidAt: null });
  return due(i, period);
});
export const PROFILE: StudentProfile = {
  student: {
    id: ID, studentNo: "01260012", code: "R-012", name: "Nusrat Jahan", classId: "c1", className: "Class 11 (HSC BMT)", classNameBn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)",
    fatherName: "Abdul Karim", motherName: "Rokeya Begum", studentPhone: "01811000222", guardianName: null, guardianPhone: "01712345678", address: "House 12, Road 4, Mirpur 10, Dhaka",
    admittedOn: "2026-01-12", status: "active", statusReason: null, statusChangedAt: null, admittedThisMonth: false, admissionMonth: "2026-01-01", photoPath: null,
  },
  assignments: [
    { id: "a1", feeTypeId: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", admissionOnly: false, frequency: "monthly", amount: "1500.00", start: "2026-01-01", end: null, active: true, endedReason: null },
    { id: "a3", feeTypeId: "f2", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", admissionOnly: true, frequency: "one_time", amount: "5000.00", start: "2026-01-01", end: null, active: true, endedReason: null },
    { id: "a6", feeTypeId: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", admissionOnly: false, frequency: "one_time", amount: "1200.00", start: "2026-06-01", end: null, active: true, endedReason: null },
    { id: "a7", feeTypeId: "f5", name: "Form Fill-up Fee", nameBn: "ফরম ফিলআপ ফি", admissionOnly: false, frequency: "one_time", amount: "3500.00", start: "2026-11-01", end: null, active: true, endedReason: null },
    { id: "a4", feeTypeId: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", admissionOnly: false, frequency: "one_time", amount: "1500.00", start: "2027-02-01", end: null, active: true, endedReason: null },
  ],
  history: [{ kind: "admission", from: null, fromBn: null, to: "Class 11 (HSC BMT)", toBn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", month: "2026-01-01", reason: null, at: "2026-01-12T04:30:00Z" }],
  dues: [
    ...TUITION.reverse(),
    { id: "o20", period: "2026-11-01", feeTypeId: "f5", name: "Form Fill-up Fee", nameBn: "ফরম ফিলআপ ফি", frequency: "one_time", due: "3500.00", paid: "0.00", waived: "0.00", outstanding: "3500.00", receipt: null, receiptId: null, paidAt: null },
    { id: "o21", period: "2026-06-01", feeTypeId: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", frequency: "one_time", due: "1200.00", paid: "1200.00", waived: "0.00", outstanding: "0.00", receipt: "DMC-001-2026-000151", receiptId: "p5", paidAt: "2026-10-03T05:00:00Z" },
    { id: "o22", period: "2026-01-01", feeTypeId: "f2", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", frequency: "one_time", due: "5000.00", paid: "5000.00", waived: "0.00", outstanding: "0.00", receipt: "DMC-001-2026-000041", receiptId: "p1", paidAt: "2026-01-12T05:20:00Z" },
  ],
  thisMonth: "2026-12-01",
  totals: { due: "27700.00", paid: "18900.00", waived: "1500.00", outstanding: "7300.00", items: 4, oldest: "2026-10-01", first: "2026-01-01" },
  dueSummary: [
    { feeTypeId: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", count: 3, first: "2026-10-01", last: "2026-12-01", total: "3800.00" },
    { feeTypeId: "f5", name: "Form Fill-up Fee", nameBn: "ফরম ফিলআপ ফি", frequency: "one_time", count: 1, first: "2026-11-01", last: "2026-11-01", total: "3500.00" },
  ],
  dueItems: [
    { id: "o9", period: "2026-10-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", outstanding: "800.00", part: true },
    { id: "o10", period: "2026-11-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", outstanding: "1500.00", part: false },
    { id: "o20", period: "2026-11-01", name: "Form Fill-up Fee", nameBn: "ফরম ফিলআপ ফি", frequency: "one_time", outstanding: "3500.00", part: false },
    { id: "o11", period: "2026-12-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", outstanding: "1500.00", part: false },
  ],
  lastPayment: { id: "p3", receipt: "DMC-001-2026-000187", amount: "700.00", paidAt: "2026-11-14T06:10:00Z", method: "bkash" },
  payments: [
    { id: "p3", receipt: "DMC-001-2026-000187", amount: "700.00", method: "bkash", paidAt: "2026-11-14T06:10:00Z", status: "confirmed", voidReason: null,
      items: [{ name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", first: "2026-10-01", last: "2026-10-01", count: 1 }] },
    { id: "p5", receipt: "DMC-001-2026-000151", amount: "2700.00", method: "cash", paidAt: "2026-10-03T05:00:00Z", status: "confirmed", voidReason: null,
      items: [{ name: "Exam Fee", nameBn: "পরীক্ষা ফি", frequency: "one_time", first: "2026-06-01", last: "2026-06-01", count: 1 },
        { name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", first: "2026-09-01", last: "2026-09-01", count: 1 }] },
    { id: "p2", receipt: "DMC-001-2026-000123", amount: "1500.00", method: "cash", paidAt: "2026-08-20T05:00:00Z", status: "confirmed", voidReason: null,
      items: [{ name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", first: "2026-08-01", last: "2026-08-01", count: 1 }] },
    { id: "p4", receipt: "DMC-001-2026-000122", amount: "1500.00", method: "cash", paidAt: "2026-08-20T04:58:00Z", status: "voided", voidReason: "Wrong student", items: [] },
  ],
  paymentCount: 14, classes: CLASSES, feeTypes: FEES,
};

/** The same student after deactivation: monthly fees stopped at December. */
export const PROFILE_INACTIVE: StudentProfile = {
  ...PROFILE,
  student: { ...PROFILE.student, status: "inactive", statusReason: "Moved to another town", statusChangedAt: "2026-12-14T08:00:00Z" },
  assignments: PROFILE.assignments.map((a) => (a.frequency === "monthly" ? { ...a, end: "2026-12-01", endedReason: "status" as const }
    : a.start > "2026-12-01" ? { ...a, active: false, endedReason: "status" as const } : a)),
};

/** Add past months: what SQL's preview returns for Monthly Tuition from January (invented). */
export const BACKFILL: BackfillPreview = {
  name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", frequency: "monthly", amount: "1500.00", startsOn: "2026-08-01", endMonth: null, continues: true,
  months: ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"], count: 5, total: "7500.00", admittedOn: "2026-08-12",
};

/** "Charge a class" preview: Exam Fee for Class 12, January (numbers invented). */
export const CHARGE: ChargeSample = {
  classId: "c2", feeTypeId: "f3", month: "2027-01", amount: "1500.00",
  preview: { students: 74, already: 3, cancelled: 1, new: 70, amount: "1500.00", total: "105000.00", month: "2027-01-01", created: 0 },
};
