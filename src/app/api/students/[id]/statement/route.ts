import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { buildStatementPdf } from "@/lib/pdf/statement";
import { RECEIPT_METHOD } from "@/lib/pdf/receipt";
import { receiptDateTime, receiptPeriod } from "@/lib/receipts";
import { formatStudentNo } from "@/lib/student-no";

export const runtime = "nodejs";

type Row = {
  institution: { name: string; address: string | null; phone: string | null; eiin: string | null };
  student: { student_no: string; name: string; status: string; class_name: string | null;
    admitted_on: string | null; guardian_phone: string | null; father_name: string | null; student_phone: string | null };
  totals: { due: string; paid: string; waived: string; outstanding: string };
  charges: { period: string; name: string; frequency: string; due: string; paid: string; waived: string; outstanding: string }[];
  charges_more: boolean;
  payments: { receipt_no: string; paid_at: string; amount: string; method: string; status: string; void_reason: string | null }[];
  payments_more: boolean;
  today: string;
};
const STATUS: Record<string, string> = { active: "Active", inactive: "Inactive", graduated: "Graduated" };
const day = (ymd: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));
const dhakaDay = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" }).format(new Date(iso));

// Student statement of account PDF (profile → Print statement). One query: student_statement (023), RLS decides.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_statement", { p_id: id });
  if (error) { console.error("student_statement failed:", error.code, error.message); return new NextResponse("Error", { status: 500 }); }
  if (!data) return new NextResponse("Not found", { status: 404 });
  const r = data as Row;
  const pdf = await buildStatementPdf({
    institution: r.institution,
    student: { name: r.student.name, code: formatStudentNo(r.student.student_no), className: r.student.class_name, status: STATUS[r.student.status] ?? r.student.status,
      admittedOn: r.student.admitted_on ? day(r.student.admitted_on) : null,
      father: r.student.father_name,
      phone: [r.student.student_phone, r.student.guardian_phone].filter(Boolean).join(" · ") || null },
    totals: r.totals,
    charges: r.charges.map((c) => ({ period: receiptPeriod(c), label: c.name, due: c.due, paid: c.paid, waived: c.waived, outstanding: c.outstanding })),
    chargesMore: r.charges_more,
    payments: r.payments.map((p) => ({ date: dhakaDay(p.paid_at), receiptNo: p.receipt_no, method: RECEIPT_METHOD[p.method] ?? p.method,
      amount: p.amount, voided: p.status === "voided", voidReason: p.void_reason })),
    paymentsMore: r.payments_more,
    dateText: day(r.today), printedAt: receiptDateTime(new Date()),
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="statement-${r.student.student_no}.pdf"`,
      "Cache-Control": "private, no-store" },
  });
}
