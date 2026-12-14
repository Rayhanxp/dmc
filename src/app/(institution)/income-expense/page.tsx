import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { ActionForm, Field } from "@/components/shared/action-form";
import { VoidEntry } from "@/components/shared/void-button";
import { recordExpense, recordIncome } from "@/actions/finance";
import { formatBDT, formatBDTFixed } from "@/lib/money";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

export default async function IncomeExpense() {
  const me = await requireRole("institution_admin");
  const supabase = await createClient();
  const [{ data: fin }, { data: incomes }, { data: expenses }] = await Promise.all([
    supabase.from("v_institution_financials").select("available_to_remit").eq("institution_id", me.institutionId!).single(),
    supabase.from("other_incomes").select("id, source, amount, income_date, status").order("income_date", { ascending: false }).limit(30),
    supabase.from("expenses").select("id, category, amount, expense_date, status").order("expense_date", { ascending: false }).limit(30),
  ]);
  const List = ({ rows, kind }: { rows: { id: string; label: string; amount: number; date: string; status: string }[]; kind: "income" | "expense" }) => (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
          <div><div className={r.status === "voided" ? "text-slate-400 line-through" : ""}>{r.label}</div><div className="text-xs text-slate-500">{r.date}{r.status === "voided" ? " · বাতিল" : ""}</div></div>
          <div className="text-right"><div className={r.status === "voided" ? "text-slate-400 line-through" : "font-medium"}>{formatBDTFixed(r.amount)}</div>{r.status === "confirmed" && <VoidEntry kind={kind} id={r.id} />}</div>
        </li>
      ))}
      {!rows.length && <li className="px-4 py-6 text-center text-slate-500">কিছু নেই</li>}
    </ul>
  );
  return (
    <div className="space-y-8">
      <div><h1 className="text-2xl font-semibold text-slate-900">আয় ও ব্যয়</h1>
        <p className="text-sm text-slate-500">ব্যয় করা যাবে সর্বোচ্চ: <strong>{formatBDT(fin?.available_to_remit ?? 0)}</strong> (Available − Pending remittance)</p></div>
      <div className="grid gap-8 lg:grid-cols-2">
        <section className="space-y-4">
          <h2 className="font-medium">অন্যান্য আয় (ফি ছাড়া)</h2>
          <ActionForm action={recordIncome} submitLabel="আয় যোগ করুন">
            <input type="hidden" name="requestId" value={randomUUID()} />
            <Field label="উৎস" name="source" placeholder="Donation, Admission form…" />
            <Field label="পরিমাণ (৳)" name="amount" type="number" />
            <label className="block text-sm font-medium text-slate-700">তারিখ<input name="date" type="date" defaultValue={today()} max={today()} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
            <Field label="বিবরণ (ঐচ্ছিক)" name="description" />
          </ActionForm>
          <List kind="income" rows={(incomes ?? []).map((r) => ({ id: r.id, label: r.source, amount: r.amount, date: r.income_date, status: r.status }))} />
        </section>
        <section className="space-y-4">
          <h2 className="font-medium">ব্যয়</h2>
          <ActionForm action={recordExpense} submitLabel="ব্যয় যোগ করুন">
            <input type="hidden" name="requestId" value={randomUUID()} />
            <Field label="খাত" name="category" placeholder="Utilities, Salary…" />
            <Field label="পরিমাণ (৳)" name="amount" type="number" />
            <label className="block text-sm font-medium text-slate-700">তারিখ<input name="date" type="date" defaultValue={today()} max={today()} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
            <Field label="বিবরণ (ঐচ্ছিক)" name="description" />
          </ActionForm>
          <List kind="expense" rows={(expenses ?? []).map((r) => ({ id: r.id, label: r.category, amount: r.amount, date: r.expense_date, status: r.status }))} />
        </section>
      </div>
    </div>
  );
}
