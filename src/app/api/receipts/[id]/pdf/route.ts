import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/auth";
import { buildReceiptPdf } from "@/lib/pdf/receipt";
import { formatBDTFixed } from "@/lib/money";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient(); // RLS decides what this user may read
  const { data: p } = await supabase.from("payments")
    .select("receipt_no, amount, method, note, reference, paid_at, status, void_reason, institutions(name, name_bn, address, phone, eiin), students(student_code, full_name)")
    .eq("id", id).maybeSingle();
  if (!p) return new NextResponse("Not found", { status: 404 });
  const { data: allocs } = await supabase.from("payment_allocations")
    .select("amount, fee_obligations(period, fee_assignments(fee_types(name)))").eq("payment_id", id);

  const st = p.students as unknown as { student_code: string; full_name: string };
  const inst = p.institutions as unknown as { name: string; name_bn: string | null; address: string | null; phone: string | null; eiin: string | null };
  const paidAtText = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }).format(new Date(p.paid_at));
  const pdf = await buildReceiptPdf({
    institution: { name: inst.name, nameBn: inst.name_bn, address: inst.address, phone: inst.phone, eiin: inst.eiin },
    reference: p.reference, receiptNo: p.receipt_no, studentCode: st.student_code, studentName: st.full_name,
    paidAtText, method: p.method, note: p.note, total: formatBDTFixed(p.amount),
    lines: (allocs ?? []).map((a) => {
      const o = a.fee_obligations as unknown as { period: string; fee_assignments: { fee_types: { name: string } } };
      return { label: `${o.fee_assignments.fee_types.name} · ${o.period.slice(0, 7)}`, amount: formatBDTFixed(a.amount) };
    }),
    voided: p.status === "voided", voidReason: p.void_reason,
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${p.receipt_no}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
