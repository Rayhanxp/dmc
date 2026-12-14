import { createClient } from "@/lib/supabase/server";

const ACTIONS: Record<string, string> = {
  create: "তৈরি", status_change: "স্ট্যাটাস পরিবর্তন", invite_admin: "Admin invite",
  record_payment: "পেমেন্ট গ্রহণ", void_payment: "পেমেন্ট বাতিল",
};

export async function AuditTable({ showInstitution }: { showInstitution: boolean }) {
  const supabase = await createClient();
  const { data: rows, error } = await supabase.from("audit_logs")
    .select("id, action, entity, entity_id, details, created_at, profiles(full_name), institutions(name)")
    .order("created_at", { ascending: false }).limit(200);
  const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });
  return (
    <>
      {error && <p className="mb-3 text-sm text-rose-700">লগ লোড করা যায়নি।</p>}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">সময়</th><th>কাজ</th><th>কে</th>{showInstitution && <th>প্রতিষ্ঠান</th>}<th>বিবরণ</th></tr></thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-4 py-3">{fmt.format(new Date(r.created_at))}</td>
                <td>{ACTIONS[r.action] ?? r.action}</td>
                <td>{(r.profiles as unknown as { full_name: string } | null)?.full_name ?? "Admin"}</td>
                {showInstitution && <td>{(r.institutions as unknown as { name: string } | null)?.name ?? "—"}</td>}
                <td className="max-w-xs break-words text-xs text-slate-500">{r.details ? JSON.stringify(r.details) : "—"}</td>
              </tr>
            ))}
            {!rows?.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">এখনো কোনো কার্যক্রম নেই।</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
