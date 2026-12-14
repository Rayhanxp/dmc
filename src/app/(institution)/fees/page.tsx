import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select } from "@/components/shared/action-form";
import { createClass, createFeeType } from "@/actions/school";
import { formatBDT } from "@/lib/money";

export default async function Fees() {
  const supabase = await createClient();
  const [{ data: types }, { data: classes }] = await Promise.all([
    supabase.from("fee_types").select("id, name, frequency, default_amount").order("name"),
    supabase.from("classes").select("id, name").order("name"),
  ]);
  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-semibold text-slate-900">Fees ও ক্লাস</h1>
      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 font-medium">ফি টাইপ</h2>
          <ul className="mb-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {types?.map((t) => <li key={t.id} className="flex justify-between px-4 py-3"><span>{t.name} · {t.frequency === "monthly" ? "মাসিক" : "এককালীন"}</span><span className="font-medium">{formatBDT(t.default_amount)}</span></li>)}
            {!types?.length && <li className="px-4 py-6 text-center text-slate-500">কোনো ফি টাইপ নেই</li>}
          </ul>
          <ActionForm action={createFeeType} submitLabel="ফি টাইপ যোগ করুন">
            <Field label="নাম" name="name" placeholder="Tuition" />
            <Select label="ধরন" name="frequency" options={[{ value: "monthly", label: "মাসিক" }, { value: "one_time", label: "এককালীন" }]} />
            <Field label="ডিফল্ট পরিমাণ (৳)" name="defaultAmount" type="number" />
          </ActionForm>
        </section>
        <section>
          <h2 className="mb-2 font-medium">ক্লাস</h2>
          <ul className="mb-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {classes?.map((c) => <li key={c.id} className="px-4 py-3">{c.name}</li>)}
            {!classes?.length && <li className="px-4 py-6 text-center text-slate-500">কোনো ক্লাস নেই</li>}
          </ul>
          <ActionForm action={createClass} submitLabel="ক্লাস যোগ করুন"><Field label="ক্লাসের নাম" name="name" /></ActionForm>
        </section>
      </div>
    </div>
  );
}
