import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { ensureObligations } from "@/actions/payments";
import { CollectForm } from "./collect-form";

export default async function Collect({ searchParams }: { searchParams: Promise<{ student?: string }> }) {
  const { student } = await searchParams;
  await ensureObligations();
  const supabase = await createClient();
  const [{ data: students }, { data: bal }] = await Promise.all([
    supabase.from("students").select("id, student_code, full_name").eq("status", "active").order("student_code"),
    supabase.from("v_obligation_balances").select("student_id, amount_outstanding").gt("amount_outstanding", 0),
  ]);
  const due = new Map<string, number>();
  bal?.forEach((b) => due.set(b.student_id, (due.get(b.student_id) ?? 0) + Number(b.amount_outstanding)));
  const list = (students ?? []).filter((s) => (due.get(s.id) ?? 0) > 0)
    .map((s) => ({ id: s.id, label: `${s.student_code} · ${s.full_name}`, due: due.get(s.id)! }));
  return (
    <div className="max-w-lg">
      <h1 className="mb-6 text-2xl font-semibold text-slate-900">ফি আদায়</h1>
      {list.length === 0
        ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">কোনো বকেয়া নেই। শিক্ষার্থীদের ফি বরাদ্দ করলে এখানে বকেয়া দেখা যাবে।</p>
        : <CollectForm students={list} initialId={student} requestId={randomUUID()} />}
    </div>
  );
}
