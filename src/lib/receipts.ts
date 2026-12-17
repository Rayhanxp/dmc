import "server-only";
import { RECEIPT_METHOD, type ReceiptData } from "@/lib/pdf/receipt";
import type { StudentStatus } from "@/lib/validators/students";

// receipt_data (migration 023) → what the voucher prints. One RPC; RLS-equivalent check inside SQL.
// Money stays decimal text from SQL to the PDF (never a float). Dates in Asia/Dhaka, English (receipts are English).

export type ReceiptRow = {
  id: string; receipt_no: string; amount: string; method: string; reference: string | null; note: string | null;
  paid_at: string; status: "confirmed" | "voided"; void_reason: string | null; voided_at: string | null; voided_by: string | null;
  received_by: string | null; dues_before: string | null; dues_after: string | null;
  institution: { name: string; name_bn: string | null; code: string; address: string | null; phone: string | null; eiin: string | null };
  student: { id: string; code: string; name: string; class_name: string | null; section: string | null; roll: number | null;
    /** at payment time (024; older payments: today's) */ status: StudentStatus; status_now: StudentStatus };
  lines: { name: string; name_bn: string | null; frequency: string; period: string; amount: string; settled: boolean }[];
};

const DHAKA = "Asia/Dhaka";
export const receiptDateTime = (iso: string | Date) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: DHAKA }).format(new Date(iso));
const monthEn = (ymd: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${ymd.slice(0, 7)}-01T00:00:00Z`));

/** The period column: "Dec 2026"; the one "Previous balance" line has no month of its own. */
export const receiptPeriod = (l: { frequency: string; period: string }) => (l.frequency === "opening_balance" ? "Previous balance" : monthEn(l.period));

/** Printed (English) only when the student was not active when paying. */
const RECEIPT_STATUS: Partial<Record<StudentStatus, string>> = { inactive: "Inactive student", graduated: "Graduated student" };

export function toReceiptPdfData(r: ReceiptRow, now = new Date()): ReceiptData {
  return {
    institution: { name: r.institution.name, address: r.institution.address, phone: r.institution.phone, eiin: r.institution.eiin },
    receiptNo: r.receipt_no,
    dateText: receiptDateTime(r.paid_at),
    student: { name: r.student.name, code: r.student.code, className: r.student.class_name, section: r.student.section,
      roll: r.student.roll === null ? null : String(r.student.roll), status: RECEIPT_STATUS[r.student.status] ?? null },
    lines: r.lines.map((l) => ({ label: l.name, period: receiptPeriod(l), amount: l.amount, part: !l.settled })),
    total: r.amount,
    method: RECEIPT_METHOD[r.method] ?? r.method,
    reference: r.reference,
    previousDues: r.dues_before, currentDues: r.dues_after,
    note: r.note, receivedBy: r.received_by, printedAt: receiptDateTime(now),
    voided: r.status === "voided", voidReason: r.void_reason,
  };
}
