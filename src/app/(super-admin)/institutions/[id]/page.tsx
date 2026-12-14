import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field } from "@/components/shared/action-form";
import { inviteAdmin, setStatus } from "@/actions/institutions";

export default async function InstitutionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: inst } = await supabase.from("institutions").select("id, name, code, location, status").eq("id", id).maybeSingle();
  if (!inst) notFound();
  const { data: links } = await supabase.from("institution_admins").select("user_id").eq("institution_id", id);
  const ids = links?.map((l) => l.user_id) ?? [];
  const { data: admins } = ids.length
    ? await supabase.from("profiles").select("id, full_name, is_active").in("id", ids)
    : { data: [] };
  const next = inst.status === "active" ? "inactive" : "active";

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">{inst.name}</h1>
        <p className="text-sm text-slate-500">{inst.code} · {inst.location ?? "অবস্থান নেই"} · {inst.status}</p>
        <form action={setStatus.bind(null, inst.id, next)} className="mt-3">
          <button className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
            {next === "inactive" ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
          </button>
        </form>
        {inst.status === "inactive" && <p className="mt-2 text-xs text-amber-700">নিষ্ক্রিয় প্রতিষ্ঠানের admin লগইন করলে ডেটা দেখতে বা লিখতে পারবে না।</p>}
      </div>
      <section>
        <h2 className="mb-2 font-medium text-slate-900">Admins</h2>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
          {admins?.map((a) => <li key={a.id} className="px-4 py-3">{a.full_name}</li>)}
          {!admins?.length && <li className="px-4 py-6 text-center text-slate-500">কোনো admin নেই</li>}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-medium text-slate-900">Admin invite করুন</h2>
        <ActionForm action={inviteAdmin} submitLabel="Invite পাঠান">
          <input type="hidden" name="institutionId" value={inst.id} />
          <Field label="পুরো নাম" name="fullName" />
          <Field label="ইমেইল" name="email" type="email" />
        </ActionForm>
      </section>
    </div>
  );
}
