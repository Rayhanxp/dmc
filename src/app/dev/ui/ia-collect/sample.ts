import type { CollectOptions, SearchRow } from "@/lib/collect-data";
import type { ReceiptRow } from "@/lib/receipts";
import { samplePic } from "../media/sample-pic";

// Invented sample for the dev previews of /collect and /collect/[id]. Never written to any database.

export const OPTIONS: CollectOptions = {
  photo: samplePic(200),
  student: { id: "00000000-0000-4000-8000-000000000001", code: "DMC-0142", name: "নুসরাত জাহান", status: "active", className: "Class 8", classNameBn: "অষ্টম শ্রেণি",
    section: "A", roll: 7 },
  totals: { due: "14000.00", paid: "10500.00", waived: "500.00", outstanding: "3000.00" },
  thisMonth: { month: "2026-12-01", state: "due" },
  items: [
    { id: "o1", period: "2026-10-01", name: "Monthly tuition", nameBn: "মাসিক বেতন", frequency: "monthly", due: "1000.00", paid: "500.00", waived: "0.00", outstanding: "500.00" },
    { id: "o2", period: "2026-11-01", name: "Monthly tuition", nameBn: "মাসিক বেতন", frequency: "monthly", due: "1000.00", paid: "0.00", waived: "0.00", outstanding: "1000.00" },
    { id: "o3", period: "2026-11-01", name: "Exam fee", nameBn: "পরীক্ষার ফি", frequency: "one_time", due: "500.00", paid: "0.00", waived: "0.00", outstanding: "500.00" },
    { id: "o4", period: "2026-12-01", name: "Monthly tuition", nameBn: "মাসিক বেতন", frequency: "monthly", due: "1000.00", paid: "0.00", waived: "0.00", outstanding: "1000.00" },
  ],
};
/** 5.3b: a graduated student who still owes (collected without reactivating). */
export const GRADUATED: CollectOptions = { ...OPTIONS, student: { ...OPTIONS.student, id: "00000000-0000-4000-8000-000000000002", code: "DMC-0098",
  name: "Arif Rahman", status: "graduated", className: "Class 10", classNameBn: "দশম শ্রেণি", section: null, roll: 12 }, photo: null };
export const PAID_UP: CollectOptions = { ...OPTIONS, totals: { due: "14000.00", paid: "13500.00", waived: "500.00", outstanding: "0.00" },
  thisMonth: { month: "2026-12-01", state: "paid" }, items: [] };

export const ROWS: SearchRow[] = [
  { id: "00000000-0000-4000-8000-000000000001", code: "DMC-0142", name: "নুসরাত জাহান", classId: "c8", section: "A", roll: 7, outstanding: "3000.00", dueItems: 4, oldestDue: "2026-10-01", status: "active", photo: samplePic(200) },
  { id: "00000000-0000-4000-8000-000000000002", code: "DMC-0098", name: "Arif Rahman", classId: "c9", section: null, roll: 12, outstanding: "2500.00", dueItems: 3, oldestDue: "2026-09-01", status: "graduated", photo: null },
  { id: "00000000-0000-4000-8000-000000000003", code: "DMC-0201", name: "সাদিয়া ইসলাম", classId: "c6", section: "B", roll: null, outstanding: "800.00", dueItems: 1, oldestDue: "2026-12-01", status: "inactive", photo: samplePic(320) },
];
export const CLASSES = [
  { id: "c6", name: "Class 6", name_bn: "ষষ্ঠ শ্রেণি" }, { id: "c8", name: "Class 8", name_bn: "অষ্টম শ্রেণি" }, { id: "c9", name: "Class 9", name_bn: "নবম শ্রেণি" },
];
export const INST = { name: "Sample Model School", name_bn: "নমুনা মডেল স্কুল", address: "Mirpur Road, Dhaka", phone: "01712 345 678" };

export const RECEIPT: ReceiptRow = {
  id: "00000000-0000-4000-8000-0000000000aa", receipt_no: "SMP-2026-000128", amount: "1500.00", method: "bkash", reference: "9K3X4F7QLM", note: "বড় ভাই টাকা দিয়েছেন",
  paid_at: "2026-12-16T04:12:00Z", status: "confirmed", void_reason: null, voided_at: null, voided_by: null, received_by: "Kamal Hossain",
  dues_before: "3000.00", dues_after: "1500.00",
  institution: { ...INST, code: "SMP-000", eiin: null },
  student: { id: "00000000-0000-4000-8000-000000000001", code: "DMC-0142", name: "নুসরাত জাহান", class_name: "Class 8", section: "A", roll: 7, status: "active", status_now: "active" },
  lines: [
    { name: "Monthly tuition", name_bn: "মাসিক বেতন", frequency: "monthly", period: "2026-10-01", amount: "500.00", settled: true },
    { name: "Monthly tuition", name_bn: "মাসিক বেতন", frequency: "monthly", period: "2026-11-01", amount: "1000.00", settled: false },
  ],
};
export const RECEIPT_VOID: ReceiptRow = { ...RECEIPT, status: "voided", void_reason: "ভুল শিক্ষার্থীর নামে নেওয়া হয়েছিল", voided_at: "2026-12-16T05:00:00Z", voided_by: "Kamal Hossain" };

/** 5.3b: paid while graduated (status printed on the receipt and the PDF). */
export const RECEIPT_GRAD: ReceiptRow = { ...RECEIPT, id: "00000000-0000-4000-8000-0000000000ac", receipt_no: "SMP-2026-000131",
  student: { ...RECEIPT.student, id: "00000000-0000-4000-8000-000000000002", code: "DMC-0098", name: "Arif Rahman", class_name: "Class 10", section: null, roll: 12,
    status: "graduated", status_now: "graduated" } };
