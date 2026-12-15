import type { ClassOption, FeeOption, StudentList, StudentProfile, StudentRow } from "@/lib/students-data";
import type { Months } from "@/components/students/student-dialogs";
import type { ChargeSample } from "@/components/students/charge-class-dialog";

// Dev-only sample for the Students previews (PR 5.2). Invented names, codes, phones and amounts; never written to any database.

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

const ROWS: StudentRow[] = [
  { id: "00000000-0000-4000-8000-000000000001", code: "2026-0012", name: "Nusrat Jahan", classId: "c1", section: "A", roll: 12, guardianName: "Abdul Karim", guardianPhone: "01712345678", status: "active", outstanding: "4500.00" },
  { id: "00000000-0000-4000-8000-000000000002", code: "2026-0013", name: "মোঃ রাকিবুল হাসান", classId: "c1", section: "A", roll: 13, guardianName: "মোঃ সেলিম", guardianPhone: "01811223344", status: "active", outstanding: "0.00" },
  { id: "00000000-0000-4000-8000-000000000003", code: "2026-0021", name: "Tanvir Ahmed", classId: "c1", section: "B", roll: 4, guardianName: null, guardianPhone: "01999887766", status: "active", outstanding: "1500.00" },
  { id: "00000000-0000-4000-8000-000000000004", code: "2025-0107", name: "Sadia Islam", classId: "c2", section: "A", roll: 7, guardianName: "Rokeya Begum", guardianPhone: null, status: "active", outstanding: "13050.50" },
  { id: "00000000-0000-4000-8000-000000000005", code: "2025-0110", name: "ফারহানা আক্তার", classId: "c2", section: null, roll: null, guardianName: "আব্দুল লতিফ", guardianPhone: "01555000111", status: "active", outstanding: "0.00" },
  { id: "00000000-0000-4000-8000-000000000006", code: "2025-0144", name: "Imran Hossain", classId: "c2", section: "B", roll: 31, guardianName: "Jalal Uddin", guardianPhone: "01612121212", status: "active", outstanding: "2600.00" },
];

export const LIST: StudentList = {
  rows: ROWS, total: 160, counts: { active: 160, inactive: 9, graduated: 74 }, sections: ["A", "B"], classes: CLASSES, feeTypes: FEES,
};

const ID = "00000000-0000-4000-8000-000000000001";
export const PROFILE: StudentProfile = {
  student: {
    id: ID, code: "2026-0012", name: "Nusrat Jahan", classId: "c1", className: "Class 11 (HSC BMT)", classNameBn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)",
    section: "A", roll: 12, guardianName: "Abdul Karim", guardianPhone: "01712345678", address: "House 12, Road 4, Mirpur 10, Dhaka",
    admittedOn: "2026-07-01", status: "active", statusReason: null, statusChangedAt: null, admittedThisMonth: false,
  },
  assignments: [
    { id: "a1", feeTypeId: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", admissionOnly: false, frequency: "monthly", amount: "1200.00", start: "2026-07-01", end: "2026-12-01", active: true, endedReason: "fee_change" },
    { id: "a5", feeTypeId: "f1", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", admissionOnly: false, frequency: "monthly", amount: "1000.00", start: "2027-01-01", end: null, active: true, endedReason: null },
    { id: "a2", feeTypeId: "f4", name: "Computer lab", nameBn: null, admissionOnly: false, frequency: "monthly", amount: "300.00", start: "2026-07-01", end: null, active: true, endedReason: null },
    { id: "a3", feeTypeId: "f2", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", admissionOnly: true, frequency: "one_time", amount: "5000.00", start: "2026-07-01", end: null, active: true, endedReason: null },
    { id: "a4", feeTypeId: "f3", name: "Exam Fee", nameBn: "পরীক্ষা ফি", admissionOnly: false, frequency: "one_time", amount: "1500.00", start: "2027-02-01", end: null, active: true, endedReason: null },
  ],
  history: [{ kind: "admission", from: null, fromBn: null, to: "Class 11 (HSC BMT)", toBn: "একাদশ শ্রেণি (এইচএসসি বিএমটি)", month: "2026-07-01", reason: null, at: "2026-07-01T04:30:00Z" }],
  dues: [
    { period: "2026-07-01", name: "Admission & Registration Fee", nameBn: "ভর্তি ও রেজিস্ট্রেশন ফি", due: "5000.00", paid: "5000.00", outstanding: "0.00" },
    { period: "2026-07-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", due: "1200.00", paid: "1200.00", outstanding: "0.00" },
    { period: "2026-08-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", due: "1200.00", paid: "1200.00", outstanding: "0.00" },
    { period: "2026-09-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", due: "1200.00", paid: "1200.00", outstanding: "0.00" },
    { period: "2026-10-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", due: "1200.00", paid: "600.00", outstanding: "600.00" },
    { period: "2026-11-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", due: "1200.00", paid: "0.00", outstanding: "1200.00" },
    { period: "2026-11-01", name: "Computer lab", nameBn: null, due: "300.00", paid: "0.00", outstanding: "300.00" },
    { period: "2026-12-01", name: "Monthly Tuition Fee", nameBn: "মাসিক বেতন", due: "1200.00", paid: "0.00", outstanding: "1200.00" },
    { period: "2026-12-01", name: "Computer lab", nameBn: null, due: "300.00", paid: "0.00", outstanding: "300.00" },
  ],
  thisMonth: "2026-12-01",
  totals: { due: "12800.00", paid: "9200.00", outstanding: "3600.00" },
  payments: [
    { id: "p3", receipt: "DMC-001-2026-000231", amount: "600.00", method: "bkash", paidAt: "2026-10-20T06:10:00Z", status: "confirmed" },
    { id: "p2", receipt: "DMC-001-2026-000188", amount: "2400.00", method: "cash", paidAt: "2026-09-05T05:00:00Z", status: "confirmed" },
    { id: "p4", receipt: "DMC-001-2026-000187", amount: "2400.00", method: "cash", paidAt: "2026-09-05T04:58:00Z", status: "voided" },
    { id: "p1", receipt: "DMC-001-2026-000102", amount: "6200.00", method: "cash", paidAt: "2026-07-01T05:20:00Z", status: "confirmed" },
  ],
  paymentCount: 4, classes: CLASSES, feeTypes: FEES,
};

/** The same student after deactivation: monthly fees stopped at December. */
export const PROFILE_INACTIVE: StudentProfile = {
  ...PROFILE,
  student: { ...PROFILE.student, status: "inactive", statusReason: "Moved to another town", statusChangedAt: "2026-12-14T08:00:00Z" },
  assignments: PROFILE.assignments.map((a) => (a.frequency === "monthly" ? { ...a, end: "2026-12-01", endedReason: "status" as const, ...(a.start > "2026-12-01" ? { active: false } : {}) }
    : a.start > "2026-12-01" ? { ...a, active: false, endedReason: "status" as const } : a)),
};

/** "Charge a class" preview: Exam Fee for Class 12, January (numbers invented). */
export const CHARGE: ChargeSample = {
  classId: "c2", section: "", feeTypeId: "f3", month: "2027-01", amount: "1500.00",
  preview: { students: 74, already: 3, cancelled: 1, new: 70, amount: "1500.00", total: "105000.00", month: "2027-01-01", created: 0 },
};
