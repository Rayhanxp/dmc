import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Chip } from "@/components/ui/kpi";
import { formatBDT } from "@/lib/money";

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

export default async function Institutions() {
  const supabase = await createClient();
  const [{ data: rows, error }, { data: stats }, { data: fin }] = await Promise.all([
    supabase.from("institutions").select("id, name, code, location, status").order("name"),
    supabase.from("v_institution_stats").select("institution_id, students_active, outstanding_dues"),
    supabase.from("v_institution_financials").select("institution_id, available"),
  ]);
  const st = new Map((stats ?? []).map((s) => [s.institution_id as string, s]));
  const fn = new Map((fin ?? []).map((s) => [s.institution_id as string, s]));
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div><h1 className="h1">Institutions</h1><div className="sub">{rows?.length ?? 0}টি প্রতিষ্ঠান</div></div>
        <Link href="/institutions/new" className="bt p">+ প্রতিষ্ঠান যোগ করুন</Link>
      </div>
      {error && <p className="msg er">তালিকা লোড করা যায়নি।</p>}
      <div className="cd tw">
        <table className="t">
          <thead><tr><th>প্রতিষ্ঠান</th><th>অবস্থান</th><th className="r">সক্রিয় শিক্ষার্থী</th><th className="r">বকেয়া</th><th className="r">Available</th><th>স্ট্যাটাস</th></tr></thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/institutions/${r.id}`} className="nm"><span className="av">{initials(r.name)}</span><span><b>{r.name}</b><small>{r.code}</small></span></Link></td>
                <td>{r.location ?? "—"}</td>
                <td className="r">{Number(st.get(r.id)?.students_active ?? 0)}</td>
                <td className="r">{formatBDT(Number(st.get(r.id)?.outstanding_dues ?? 0))}</td>
                <td className="r">{formatBDT(Number(fn.get(r.id)?.available ?? 0))}</td>
                <td><Chip tone={r.status === "active" ? "ok" : "nt"}>{r.status === "active" ? "Active" : "Inactive"}</Chip></td>
              </tr>
            ))}
            {rows?.length === 0 && <tr><td colSpan={6} className="empty">এখনো কোনো প্রতিষ্ঠান নেই। প্রথমটি যোগ করুন।</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
