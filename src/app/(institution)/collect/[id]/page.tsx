import { getLocale } from "next-intl/server";
import { formatDateTime } from "@/i18n/format";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { formatBDTFixed } from "@/lib/money";
import { VoidForm } from "./void-form";

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: p } = await supabase.from("payments")
    .select("id, receipt_no, amount, method, note, paid_at, status, void_reason, students(student_code, full_name)").eq("id", id).maybeSingle();
  if (!p) notFound();
  const { data: allocs } = await supabase.from("payment_allocations")
    .select("amount, fee_obligations(period, fee_assignments(fee_types(name)))").eq("payment_id", id);
  const st = p.students as unknown as { student_code: string; full_name: string };
  const when = formatDateTime(p.paid_at, await getLocale());
  return (
    <div className="max-w-lg space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between">
          <div><div className="text-xs text-slate-500">Receipt</div><div className="text-lg font-semibold">{p.receipt_no}</div></div>
          {p.status === "voided" && <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700">বাতিল</span>}
        </div>
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-slate-500">শিক্ষার্থী</dt><dd>{st.student_code} · {st.full_name}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">তারিখ</dt><dd>{when}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">মাধ্যম</dt><dd>{p.method}</dd></div>
          {p.note && <div className="flex justify-between"><dt className="text-slate-500">নোট</dt><dd>{p.note}</dd></div>}
        </dl>
        <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-sm">
          {allocs?.map((a, i) => {
            const o = a.fee_obligations as unknown as { period: string; fee_assignments: { fee_types: { name: string } } };
            return <li key={i} className="flex justify-between py-2"><span>{o.fee_assignments.fee_types.name} · {o.period.slice(0, 7)}</span><span>{formatBDTFixed(a.amount)}</span></li>;
          })}
        </ul>
        <div className="mt-3 flex justify-between border-t border-slate-200 pt-3 font-semibold"><span>মোট</span><span>{formatBDTFixed(p.amount)}</span></div>
        {p.status === "voided" && <p className="mt-3 text-sm text-rose-700">কারণ: {p.void_reason}</p>}
      </div>
      <a href={`/api/receipts/${p.id}/pdf`} target="_blank" className="inline-block rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">PDF receipt খুলুন</a>
      {p.status === "confirmed" && (
        <section><h2 className="mb-2 font-medium">ভুল হয়েছে?</h2><VoidForm paymentId={p.id} /></section>
      )}
      <Link href="/collect" className="text-sm text-indigo-700">← আরেকটি আদায়</Link>
    </div>
  );
}
