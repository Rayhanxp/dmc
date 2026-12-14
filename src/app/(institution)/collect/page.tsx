import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { ensureObligations } from "@/actions/payments";
import { CollectForm } from "./collect-form";

export default async function Collect({ searchParams }: { searchParams: Promise<{ student?: string }> }) {
  const { student } = await searchParams;
  await ensureObligations();
  const supabase = await createClient();
  // Per-student outstanding is summed in SQL (v_student_dues, NUMERIC), not in JS.
  const [{ data: students }, { data: dues }] = await Promise.all([
    supabase.from("students").select("id, student_code, full_name").eq("status", "active").order("student_code"),
    supabase.from("v_student_dues").select("student_id, outstanding").gt("outstanding", 0),
  ]);
  const due = new Map<string, string>((dues ?? []).map((d) => [d.student_id, String(d.outstanding)]));
  const list = (students ?? []).filter((s) => due.has(s.id))
    .map((s) => ({ id: s.id, label: `${s.student_code} · ${s.full_name}`, due: due.get(s.id)! }));
  // A ?student= link for someone with nothing due (or not visible here) must not silently pick a different student.
  const requested = student && !list.some((s) => s.id === student) ? student : undefined;
  return (
    <div className="max-w-lg">
      <h1 className="mb-6 text-2xl font-semibold text-slate-900">ফি আদায়</h1>
      {requested && <p className="msg wn" role="status" style={{ marginBottom: 16 }}>নির্বাচিত শিক্ষার্থীর কোনো বকেয়া নেই (বা তিনি সক্রিয় নন)। নিচের তালিকা থেকে শিক্ষার্থী বেছে নিন।</p>}
      {list.length === 0
        ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">কোনো বকেয়া নেই। শিক্ষার্থীদের ফি বরাদ্দ করলে এখানে বকেয়া দেখা যাবে।</p>
        : <CollectForm students={list} initialId={requested ? undefined : student} requestId={randomUUID()} />}
    </div>
  );
}
