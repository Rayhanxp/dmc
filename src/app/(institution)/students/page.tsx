import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select } from "@/components/shared/action-form";
import { createStudent } from "@/actions/school";

export default async function Students() {
  const supabase = await createClient();
  const [{ data: students, error }, { data: classes }] = await Promise.all([
    supabase.from("students").select("id, student_code, full_name, status, classes(name)").order("student_code"),
    supabase.from("classes").select("id, name").is("archived_at", null).order("sort_order").order("name"),
  ]);
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <section>
        <h1 className="text-2xl font-semibold text-slate-900">Students</h1>
        {error && <p className="mt-3 text-sm text-rose-700">তালিকা লোড করা যায়নি।</p>}
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">ID</th><th>নাম</th><th>ক্লাস</th><th>স্ট্যাটাস</th></tr></thead>
            <tbody>
              {students?.map((s) => (
                <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3">{s.student_code}</td>
                  <td><Link className="font-medium text-indigo-700" href={`/students/${s.id}`}>{s.full_name}</Link></td>
                  <td>{(s.classes as unknown as { name: string } | null)?.name ?? "—"}</td>
                  <td>{s.status === "active" ? "Active" : "Inactive"}</td>
                </tr>
              ))}
              {!students?.length && <tr><td colSpan={4} className="px-4 py-10 text-center text-slate-500">এখনো কোনো শিক্ষার্থী নেই।</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <aside className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 font-medium">নতুন শিক্ষার্থী</h2>
        {!classes?.length && <p className="mb-3 text-xs text-amber-700">ক্লাস ছাড়াও যোগ করা যায়। ক্লাস যোগ করতে Settings → Classes-এ যান।</p>}
        <ActionForm action={createStudent} submitLabel="যোগ করুন">
          <Field label="Student ID" name="studentCode" />
          <Field label="পুরো নাম" name="fullName" />
          <Select label="ক্লাস" name="classId" options={[{ value: "", label: "— নেই —" }, ...(classes ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
          <Field label="অভিভাবকের নাম" name="guardianName" />
          <Field label="অভিভাবকের মোবাইল" name="guardianPhone" placeholder="01XXXXXXXXX" />
        </ActionForm>
      </aside>
    </div>
  );
}
