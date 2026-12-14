import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select } from "@/components/shared/action-form";
import { assignFee } from "@/actions/school";
import { formatBDT } from "@/lib/money";

export default async function StudentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: s } = await supabase.from("students").select("id, student_code, full_name, guardian_name, guardian_phone, classes(name)").eq("id", id).maybeSingle();
  if (!s) notFound();
  const [{ data: assigns }, { data: types }] = await Promise.all([
    supabase.from("fee_assignments").select("id, amount, start_month, end_month, is_active, fee_types(name, frequency)").eq("student_id", id).order("start_month", { ascending: false }),
    supabase.from("fee_types").select("id, name, default_amount").eq("is_active", true).order("name"),
  ]);
  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">{s.full_name}</h1>
        <p className="text-sm text-slate-500">{s.student_code} · {(s.classes as unknown as { name: string } | null)?.name ?? "ক্লাস নেই"} · {s.guardian_name ?? "অভিভাবক অজানা"} {s.guardian_phone ?? ""}</p>
      </div>
      <Link href={`/collect?student=${s.id}`} className="inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">ফি আদায় করুন</Link>
      <section>
        <h2 className="mb-2 font-medium">বরাদ্দকৃত ফি</h2>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
          {assigns?.map((a) => {
            const ft = a.fee_types as unknown as { name: string; frequency: string };
            return <li key={a.id} className="flex justify-between px-4 py-3"><span>{ft.name} · {ft.frequency === "monthly" ? "মাসিক" : "এককালীন"} · {a.start_month.slice(0, 7)} থেকে</span><span className="font-medium">{formatBDT(a.amount)}</span></li>;
          })}
          {!assigns?.length && <li className="px-4 py-6 text-center text-slate-500">কোনো ফি বরাদ্দ নেই</li>}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-medium">ফি বরাদ্দ করুন</h2>
        {!types?.length ? <p className="text-sm text-amber-700">আগে Fees পেজে একটি ফি টাইপ তৈরি করুন।</p> : (
          <ActionForm action={assignFee} submitLabel="বরাদ্দ করুন">
            <input type="hidden" name="studentId" value={s.id} />
            <Select label="ফি টাইপ" name="feeTypeId" options={types.map((t) => ({ value: t.id, label: `${t.name} (${formatBDT(t.default_amount)})` }))} />
            <Field label="পরিমাণ (৳)" name="amount" type="number" />
            <Field label="শুরুর মাস" name="startMonth" type="month" />
          </ActionForm>
        )}
      </section>
    </div>
  );
}
